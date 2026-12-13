"""Excel workbook parser for university schedules."""

import re
from typing import Any

from openpyxl.workbook import Workbook
from openpyxl.worksheet.worksheet import Worksheet

from backend.schedule.cell_parser import parse_lesson_cell
from backend.schedule.llm_fallback import LLMFallbackService
from backend.schedule.models import (
    LessonCellData,
    ParsedLesson,
    ScheduleParseResult,
    UnresolvedCell,
    WeekParity,
    WorkbookGroupInfo,
    WorkbookInspection,
    WorkbookSheetInfo,
)
from backend.schedule.normalization import normalize_group_name

TIME_REGEX = re.compile(r"(\d{1,2}:\d{2})\s*[-—–]\s*(\d{1,2}:\d{2})")
COURSE_REGEX = re.compile(r"(\d+)\s*курс", re.IGNORECASE)
NON_GROUP_HEADERS = {"числитель", "знаменатель", "часы звонков"}


class ScheduleStructureError(ValueError):
    """Raised when the workbook does not match the expected timetable layout."""


def normalize_time(t_str: str) -> str:
    """Normalize H:MM into 0H:MM format."""
    parts = t_str.strip().split(":")
    if len(parts) == 2:
        return f"{int(parts[0]):02d}:{parts[1]}"
    return t_str.strip()


class ScheduleExcelParser:
    """Parses semester schedule from Excel worksheets into structured JSON."""

    def __init__(self, llm_service: LLMFallbackService | None = None) -> None:
        self.llm_service = llm_service

    def _resolve_merge_range(
        self, ws: Worksheet, row: int, col: int
    ) -> tuple[int, int, int, int] | None:
        """Find merged range (min_row, max_row, min_col, max_col) if cell is merged."""
        for rng in ws.merged_cells.ranges:
            if rng.min_row <= row <= rng.max_row and rng.min_col <= col <= rng.max_col:
                return (rng.min_row, rng.max_row, rng.min_col, rng.max_col)
        return None

    def _get_cell_value(self, ws: Worksheet, row: int, col: int) -> Any:
        """Get cell value, looking up top-left value if merged."""
        rng = self._resolve_merge_range(ws, row, col)
        if rng:
            min_r, _, min_c, _ = rng
            return ws.cell(row=min_r, column=min_c).value
        return ws.cell(row=row, column=col).value

    def _schedule_sheet_names(self, wb: Workbook) -> list[str]:
        """Return names of sheets that look like timetables."""
        names = [name for name in wb.sheetnames if "расписание" in name.lower()]
        if not names:
            raise ScheduleStructureError(
                "No schedule sheets found: expected a sheet named 'Расписание …'"
            )
        return names

    def _read_column_meta(self, ws: Worksheet) -> dict[int, dict[str, Any]]:
        """Read per-column course, group, direction and program headers."""
        column_meta: dict[int, dict[str, Any]] = {}
        for c in range(3, ws.max_column + 1):
            course_val = str(self._get_cell_value(ws, 1, c) or "")
            group_val = str(self._get_cell_value(ws, 2, c) or "")
            direction_val = str(self._get_cell_value(ws, 3, c) or "")
            program_val = str(self._get_cell_value(ws, 4, c) or "")

            course_match = COURSE_REGEX.search(course_val)
            course_num = int(course_match.group(1)) if course_match else 1

            group_name = normalize_group_name(group_val)
            if group_name and group_name.lower() not in NON_GROUP_HEADERS:
                column_meta[c] = {
                    "course": course_num,
                    "group": group_name,
                    "direction": direction_val.strip(),
                    "program": program_val.strip() or None,
                    "subgroup": None,
                }

        group_columns: dict[tuple[int, str], list[int]] = {}
        for c, meta in column_meta.items():
            group_columns.setdefault((meta["course"], meta["group"]), []).append(c)
        for columns in group_columns.values():
            if len(columns) != 2:
                continue
            for subgroup, c in enumerate(sorted(columns), start=1):
                column_meta[c]["subgroup"] = subgroup
        return column_meta

    def inspect_workbook(self, wb: Workbook) -> WorkbookInspection:
        """Describe schedule sheets and their group columns without parsing rows."""
        sheets: list[WorkbookSheetInfo] = []
        for sheet_name in self._schedule_sheet_names(wb):
            column_meta = self._read_column_meta(wb[sheet_name])
            seen: set[tuple[int, str]] = set()
            groups: list[WorkbookGroupInfo] = []
            for c in sorted(column_meta):
                meta = column_meta[c]
                key = (meta["course"], meta["group"])
                if key in seen:
                    continue
                seen.add(key)
                groups.append(WorkbookGroupInfo(course=key[0], name=key[1]))
            sheets.append(WorkbookSheetInfo(name=sheet_name, groups=groups))
        return WorkbookInspection(sheets=sheets)

    def _filter_column_meta(
        self,
        column_meta: dict[int, dict[str, Any]],
        sheet_name: str,
        course: int | None,
        group_name: str | None,
    ) -> dict[int, dict[str, Any]]:
        """Keep only the columns of the requested sheet course and group."""
        filtered = column_meta
        if course is not None:
            filtered = {
                c: meta for c, meta in filtered.items() if meta["course"] == course
            }
        if group_name is not None:
            wanted = normalize_group_name(group_name)
            filtered = {
                c: meta for c, meta in filtered.items() if meta["group"] == wanted
            }
        if (course is not None or group_name is not None) and not filtered:
            target = group_name or f"курс {course}"
            available = sorted(
                {
                    meta["group"]
                    for meta in column_meta.values()
                    if course is None or meta["course"] == course
                }
            )
            if not available:
                available = sorted({meta["group"] for meta in column_meta.values()})
            hint = (
                f". В файле: {', '.join(repr(name) for name in available)}"
                if available
                else ""
            )
            raise ScheduleStructureError(
                f"Группа '{target}' не найдена на листе '{sheet_name}'{hint}"
            )
        return filtered

    async def parse_workbook(
        self,
        wb: Workbook,
        *,
        sheet_name: str | None = None,
        course: int | None = None,
        group_name: str | None = None,
    ) -> ScheduleParseResult:
        """Parse schedule sheets, optionally limited to one course and group."""
        schedule_sheets = self._schedule_sheet_names(wb)
        if sheet_name is not None:
            if sheet_name not in schedule_sheets:
                raise ScheduleStructureError(
                    f"Sheet '{sheet_name}' is not a schedule sheet"
                )
            schedule_sheets = [sheet_name]

        result = ScheduleParseResult()
        for current_sheet in schedule_sheets:
            sheet_result = await self.parse_worksheet(
                wb[current_sheet],
                course=course,
                group_name=group_name,
            )
            result.lessons.extend(sheet_result.lessons)
            result.unresolved_cells.extend(sheet_result.unresolved_cells)
            result.total_cells_processed += sheet_result.total_cells_processed
            result.regex_parsed_count += sheet_result.regex_parsed_count
            result.llm_parsed_count += sheet_result.llm_parsed_count
            result.unresolved_count += sheet_result.unresolved_count
        return result

    async def parse_worksheet(
        self,
        ws: Worksheet,
        *,
        course: int | None = None,
        group_name: str | None = None,
    ) -> ScheduleParseResult:
        """Parse a single worksheet grid, optionally scoped to one group."""
        result = ScheduleParseResult()
        max_col = ws.max_column
        max_row = ws.max_row

        column_meta = self._filter_column_meta(
            self._read_column_meta(ws), str(ws.title), course, group_name
        )

        if max_row < 5 or max_col < 3:
            return result

        current_day: str = ""
        current_pair_num: int = 0
        current_time_start: str = "08:00"
        current_time_end: str = "09:35"

        processed_ranges: set[tuple[int, int, int, int]] = set()
        lesson_records: list[tuple[ParsedLesson, str]] = []
        slot_first: dict[tuple[object, ...], int] = {}
        conflicted: set[int] = set()
        unresolved_keys: set[tuple[object, ...]] = set()

        r = 5
        while r <= max_row:
            day_val = self._get_cell_value(ws, r, 1)
            if day_val and str(day_val).strip():
                day_text = str(day_val).strip()
                if day_text != current_day:
                    current_day = day_text
                    current_pair_num = 0

            time_val = self._get_cell_value(ws, r, 2)
            time_range = self._resolve_merge_range(ws, r, 2)
            is_new_slot = bool(time_val and str(time_val).strip()) and (
                time_range is None or time_range[0] == r
            )
            if is_new_slot:
                current_pair_num += 1
                match = TIME_REGEX.search(str(time_val))
                if match:
                    current_time_start = normalize_time(match.group(1))
                    current_time_end = normalize_time(match.group(2))

            pair_row_start = time_range[0] if time_range else r
            pair_row_end = time_range[1] if time_range else r + 1

            for c in sorted(column_meta.keys()):
                raw_val = ws.cell(row=r, column=c).value
                rng = self._resolve_merge_range(ws, r, c)
                if rng:
                    min_r, max_r, min_c, max_c = rng
                    if (r, c) != (min_r, min_c):
                        continue
                    range_key = rng
                    cell_text = str(raw_val or "").strip()
                else:
                    range_key = (r, r, c, c)
                    min_r, max_r, min_c, max_c = range_key
                    cell_text = str(raw_val or "").strip()

                if not cell_text or range_key in processed_ranges:
                    continue

                processed_ranges.add(range_key)
                result.total_cells_processed += 1

                if min_r == pair_row_start and max_r >= pair_row_end:
                    parity = WeekParity.BOTH
                elif r == pair_row_start:
                    parity = WeekParity.NUMERATOR
                else:
                    parity = WeekParity.DENOMINATOR

                cell_data: LessonCellData | None = parse_lesson_cell(cell_text)
                if cell_data:
                    result.regex_parsed_count += 1
                elif self.llm_service and result.llm_parsed_count < 50:
                    cell_data = await self.llm_service.resolve(cell_text)
                    if cell_data:
                        result.llm_parsed_count += 1
                    else:
                        result.unresolved_count += 1
                else:
                    result.unresolved_count += 1

                if not cell_data:
                    for target_col in range(min_c, max_c + 1):
                        if target_col not in column_meta:
                            continue
                        meta = column_meta[target_col]
                        unresolved_key = (
                            cell_text,
                            meta["course"],
                            meta["group"],
                            current_day,
                            current_pair_num,
                            parity,
                        )
                        if unresolved_key in unresolved_keys:
                            continue
                        unresolved_keys.add(unresolved_key)
                        result.unresolved_cells.append(
                            UnresolvedCell(
                                raw_text=cell_text,
                                course=meta["course"],
                                group=meta["group"],
                                day_of_week=current_day,
                                pair_number=current_pair_num,
                                start_time=current_time_start,
                                end_time=current_time_end,
                                week_parity=parity,
                            )
                        )
                    continue

                for target_col in range(min_c, max_c + 1):
                    if target_col not in column_meta:
                        continue
                    meta = column_meta[target_col]
                    lesson = ParsedLesson(
                        course=meta["course"],
                        direction=meta["direction"],
                        program=meta["program"],
                        group=meta["group"],
                        subgroup=meta["subgroup"],
                        day_of_week=current_day,
                        pair_number=current_pair_num,
                        start_time=current_time_start,
                        end_time=current_time_end,
                        week_parity=parity,
                        subject=cell_data.subject,
                        subject_id=cell_data.subject_id,
                        teacher=cell_data.teacher,
                        teacher_title=cell_data.teacher_title,
                        room=cell_data.room,
                        is_online=cell_data.is_online,
                        lesson_type=cell_data.lesson_type,
                        notes=cell_data.notes,
                        parsed_by=cell_data.parsed_by,
                    )
                    slot_key = (
                        lesson.group,
                        lesson.day_of_week,
                        lesson.pair_number,
                        lesson.week_parity,
                        lesson.subgroup,
                    )
                    first_index = slot_first.get(slot_key)
                    if first_index is None:
                        slot_first[slot_key] = len(lesson_records)
                    elif lesson_records[first_index][0].subject != lesson.subject:
                        conflicted.add(first_index)
                        conflicted.add(len(lesson_records))
                    lesson_records.append((lesson, cell_text))

            r += 1

        for index, (lesson, raw_text) in enumerate(lesson_records):
            if index not in conflicted:
                result.lessons.append(lesson)
                continue
            if lesson.parsed_by == "regex":
                result.regex_parsed_count -= 1
            else:
                result.llm_parsed_count -= 1
            unresolved_key = (
                raw_text,
                lesson.course,
                lesson.group,
                lesson.day_of_week,
                lesson.pair_number,
                lesson.week_parity,
            )
            if unresolved_key in unresolved_keys:
                continue
            unresolved_keys.add(unresolved_key)
            result.unresolved_cells.append(
                UnresolvedCell(
                    raw_text=raw_text,
                    course=lesson.course,
                    group=lesson.group,
                    day_of_week=lesson.day_of_week,
                    pair_number=lesson.pair_number,
                    start_time=lesson.start_time,
                    end_time=lesson.end_time,
                    week_parity=lesson.week_parity,
                )
            )

        result.unresolved_count = len(result.unresolved_cells)
        return result
