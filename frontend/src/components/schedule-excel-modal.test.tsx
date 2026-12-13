import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { api } from "@/lib/api";
import { apiPair } from "@/lib/test-fixtures";
import { ScheduleExcelModal } from "./schedule-excel-modal";

jest.mock("@/lib/api", () => ({
  api: {
    inspectScheduleWorkbook: jest.fn(),
    parseScheduleWorkbook: jest.fn(),
    importScheduleWorkbook: jest.fn(),
    createSchedulePair: jest.fn(),
    listAdminGroups: jest.fn(),
  },
}));

const mockedApi = api as jest.Mocked<typeof api>;

const INSPECTION = {
  sheets: [
    {
      name: "Расписание (бак., спец.)",
      groups: [
        { course: 1, name: "11 группа" },
        { course: 1, name: "12 группа" },
        { course: 2, name: "1 группа" },
      ],
    },
    {
      name: "Расписание (маг.)",
      groups: [{ course: 1, name: "18 группа" }],
    },
  ],
};

const SCOPE = {
  sheet_name: "Расписание (бак., спец.)",
  course: 1,
  group_name: "11 группа",
};

describe("ScheduleExcelModal", () => {
  const onImportComplete = jest.fn();
  const onClose = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockedApi.inspectScheduleWorkbook.mockResolvedValue(INSPECTION);
    mockedApi.listAdminGroups.mockResolvedValue([]);
  });

  function uploadFile(): void {
    const file = new File(["dummy content"], "schedule.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const fileInput = screen.getByLabelText(/Выбрать .xlsx файл/i, {
      selector: "input",
    });
    fireEvent.change(fileInput, { target: { files: [file] } });
  }

  it("parses only the preselected elder group and imports it", async () => {
    const user = userEvent.setup();

    mockedApi.parseScheduleWorkbook.mockResolvedValue({
      lessons: [
        {
          course: 1,
          direction: "09.03.01",
          program: null,
          group: "11 группа",
          subgroup: 1,
          day_of_week: "Понедельник",
          pair_number: 1,
          start_time: "08:30",
          end_time: "10:05",
          week_parity: "both",
          subject: "Математический анализ",
          teacher: "Иванов И.И.",
          is_online: false,
          lesson_type: "lecture",
          notes: [],
          parsed_by: "regex",
        },
      ],
      unresolved_cells: [
        {
          raw_text: "Спецкурс / проф. Смирнов",
          course: 1,
          group: "11 группа",
          day_of_week: "Понедельник",
          pair_number: 2,
          start_time: "10:15",
          end_time: "11:50",
          week_parity: "numerator",
        },
      ],
      total_cells_processed: 2,
      regex_parsed_count: 1,
      llm_parsed_count: 0,
      unresolved_count: 1,
    });
    mockedApi.importScheduleWorkbook.mockResolvedValue({
      groups_processed: 1,
      pairs_saved: 1,
    });
    mockedApi.createSchedulePair.mockResolvedValue(apiPair({ id: "mock-pair" }));

    render(
      <ScheduleExcelModal
        open={true}
        groupId="test-group-id"
        groupName="11 группа"
        onClose={onClose}
        onImportComplete={onImportComplete}
      />,
    );

    uploadFile();

    expect(await screen.findByLabelText("Группа")).toHaveValue("11 группа");
    expect(mockedApi.parseScheduleWorkbook).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("button", { name: "Разобрать выбранную группу" }),
    );

    expect(
      await screen.findByText(/Спорные \/ нераспознанные ячейки \(1\)/i),
    ).toBeInTheDocument();
    expect(mockedApi.parseScheduleWorkbook).toHaveBeenCalledWith(
      expect.any(File),
      SCOPE,
    );

    await user.click(screen.getByRole("button", { name: /Добавить в расписание/i }));
    expect(
      await screen.findByText("Все ячейки таблицы успешно распознаны!"),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Сохранить в расписание группы" }),
    );

    await waitFor(() => {
      expect(mockedApi.importScheduleWorkbook).toHaveBeenCalledWith(
        expect.any(File),
        { ...SCOPE, target_group_id: "test-group-id" },
      );
      expect(mockedApi.createSchedulePair).toHaveBeenCalledWith(
        expect.objectContaining({
          group_id: "test-group-id",
          subject: "Спецкурс / проф. Смирнов",
          day_of_week: "Понедельник",
          pair_number: 2,
        }),
      );
      expect(onImportComplete).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("re-parses when the user picks another course and group", async () => {
    const user = userEvent.setup();
    mockedApi.parseScheduleWorkbook.mockResolvedValue({
      lessons: [],
      unresolved_cells: [],
      total_cells_processed: 0,
      regex_parsed_count: 0,
      llm_parsed_count: 0,
      unresolved_count: 0,
    });

    render(
      <ScheduleExcelModal
        open={true}
        groupName="11 группа"
        onClose={onClose}
        onImportComplete={onImportComplete}
      />,
    );

    uploadFile();
    await screen.findByLabelText("Группа");

    await user.selectOptions(screen.getByLabelText("Курс"), "2");
    await user.selectOptions(screen.getByLabelText("Группа"), "1 группа");
    await user.click(
      screen.getByRole("button", { name: "Разобрать выбранную группу" }),
    );

    await waitFor(() => {
      expect(mockedApi.parseScheduleWorkbook).toHaveBeenCalledWith(expect.any(File), {
        sheet_name: "Расписание (бак., спец.)",
        course: 2,
        group_name: "1 группа",
      });
    });
  });

  it("warns when the platform group is absent from the file", async () => {
    render(
      <ScheduleExcelModal
        open={true}
        groupId="test-group-id"
        groupName="ИБ 11"
        onClose={onClose}
        onImportComplete={onImportComplete}
      />,
    );

    uploadFile();

    expect(
      await screen.findByText(/Группы «ИБ 11» нет в файле/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Группа")).toHaveValue("11 группа");
  });

  it("hides the notice once the user picks a group explicitly", async () => {
    const user = userEvent.setup();

    render(
      <ScheduleExcelModal
        open={true}
        groupId="test-group-id"
        groupName="ИБ 11"
        onClose={onClose}
        onImportComplete={onImportComplete}
      />,
    );

    uploadFile();
    await screen.findByText(/выбрана «11 группа»/i);

    await user.selectOptions(screen.getByLabelText("Группа"), "12 группа");

    expect(screen.queryByText(/выбрана «11 группа»/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/выбрана «12 группа»/i)).not.toBeInTheDocument();
  });

  it("imports into the target group chosen in the modal when the profile has none", async () => {
    const user = userEvent.setup();
    mockedApi.listAdminGroups.mockResolvedValue([
      { id: "group-a", name: "ИБ 11", created_at: "2026-09-01", helpers: [], students_count: 0 },
      { id: "group-b", name: "ИБ 12", created_at: "2026-09-01", helpers: [], students_count: 0 },
    ]);
    mockedApi.parseScheduleWorkbook.mockResolvedValue({
      lessons: [],
      unresolved_cells: [],
      total_cells_processed: 0,
      regex_parsed_count: 0,
      llm_parsed_count: 0,
      unresolved_count: 0,
    });
    mockedApi.importScheduleWorkbook.mockResolvedValue({
      groups_processed: 1,
      pairs_saved: 0,
    });

    render(
      <ScheduleExcelModal
        open={true}
        onClose={onClose}
        onImportComplete={onImportComplete}
      />,
    );

    uploadFile();
    await user.selectOptions(
      await screen.findByLabelText("Группа платформы"),
      "group-b",
    );
    await user.click(
      screen.getByRole("button", { name: "Разобрать выбранную группу" }),
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Сохранить в расписание группы",
      }),
    );

    await waitFor(() => {
      expect(mockedApi.importScheduleWorkbook).toHaveBeenCalledWith(
        expect.any(File),
        expect.objectContaining({ target_group_id: "group-b" }),
      );
    });
  });

  it("reports a failed group list instead of silently offering nothing", async () => {
    mockedApi.listAdminGroups.mockRejectedValue(new Error("forbidden"));

    render(
      <ScheduleExcelModal
        open={true}
        onClose={onClose}
        onImportComplete={onImportComplete}
      />,
    );

    expect(
      await screen.findByText(/Не удалось загрузить список групп/i),
    ).toBeInTheDocument();
  });

  it("keeps the imported timetable and reports manual pairs that failed", async () => {
    const user = userEvent.setup();
    mockedApi.parseScheduleWorkbook.mockResolvedValue({
      lessons: [],
      unresolved_cells: [
        {
          raw_text: "Спецкурс / проф. Смирнов",
          course: 1,
          group: "11 группа",
          day_of_week: "Понедельник",
          pair_number: 2,
          start_time: "10:15",
          end_time: "11:50",
          week_parity: "numerator",
        },
      ],
      total_cells_processed: 1,
      regex_parsed_count: 0,
      llm_parsed_count: 0,
      unresolved_count: 1,
    });
    mockedApi.importScheduleWorkbook.mockResolvedValue({
      groups_processed: 1,
      pairs_saved: 1,
    });
    mockedApi.createSchedulePair.mockRejectedValue(new Error("409"));

    render(
      <ScheduleExcelModal
        open={true}
        groupId="test-group-id"
        groupName="11 группа"
        onClose={onClose}
        onImportComplete={onImportComplete}
      />,
    );

    uploadFile();
    await screen.findByLabelText("Группа");
    await user.click(
      screen.getByRole("button", { name: "Разобрать выбранную группу" }),
    );
    await user.click(
      await screen.findByRole("button", { name: /Добавить в расписание/i }),
    );
    await user.click(
      screen.getByRole("button", { name: "Сохранить в расписание группы" }),
    );

    expect(
      await screen.findByText(/не удалось добавить пары: Спецкурс/i),
    ).toBeInTheDocument();
    expect(onImportComplete).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("lets an admin import into another group", async () => {
    const user = userEvent.setup();
    mockedApi.listAdminGroups.mockResolvedValue([
      { id: "group-a", name: "ИБ 11", created_at: "2026-09-01", helpers: [], students_count: 0 },
      { id: "group-b", name: "ИБ 12", created_at: "2026-09-01", helpers: [], students_count: 0 },
    ]);
    mockedApi.parseScheduleWorkbook.mockResolvedValue({
      lessons: [],
      unresolved_cells: [],
      total_cells_processed: 0,
      regex_parsed_count: 0,
      llm_parsed_count: 0,
      unresolved_count: 0,
    });
    mockedApi.importScheduleWorkbook.mockResolvedValue({
      groups_processed: 1,
      pairs_saved: 0,
    });

    render(
      <ScheduleExcelModal
        open={true}
        groupId="group-a"
        groupName="ИБ 11"
        canPickGroup={true}
        onClose={onClose}
        onImportComplete={onImportComplete}
      />,
    );

    uploadFile();
    await screen.findByLabelText("Группа");
    await user.selectOptions(
      await screen.findByLabelText("Группа платформы"),
      "group-b",
    );
    await user.click(
      screen.getByRole("button", { name: "Разобрать выбранную группу" }),
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Сохранить в расписание группы",
      }),
    );

    await waitFor(() => {
      expect(mockedApi.importScheduleWorkbook).toHaveBeenCalledWith(
        expect.any(File),
        expect.objectContaining({ target_group_id: "group-b" }),
      );
    });
  });

  it("defaults to the first loaded group when profile has none and keeps manual pairs aligned", async () => {
    const user = userEvent.setup();
    mockedApi.listAdminGroups.mockResolvedValue([
      { id: "group-a", name: "ИБ 11", created_at: "2026-09-01", helpers: [], students_count: 0 },
      { id: "group-b", name: "12 группа", created_at: "2026-09-01", helpers: [], students_count: 0 },
    ]);
    mockedApi.parseScheduleWorkbook.mockResolvedValue({
      lessons: [],
      unresolved_cells: [
        {
          raw_text: "Спецкурс / проф. Смирнов",
          course: 1,
          group: "11 группа",
          day_of_week: "Понедельник",
          pair_number: 2,
          start_time: "10:15",
          end_time: "11:50",
          week_parity: "numerator",
        },
      ],
      total_cells_processed: 1,
      regex_parsed_count: 0,
      llm_parsed_count: 0,
      unresolved_count: 1,
    });
    mockedApi.importScheduleWorkbook.mockResolvedValue({
      groups_processed: 1,
      pairs_saved: 0,
    });
    mockedApi.createSchedulePair.mockResolvedValue(apiPair({ id: "mock-pair" }));

    render(
      <ScheduleExcelModal
        open={true}
        onClose={onClose}
        onImportComplete={onImportComplete}
      />,
    );

    const targetSelect = await screen.findByLabelText("Группа платформы");
    expect(targetSelect).toHaveValue("group-a");

    await user.selectOptions(targetSelect, "group-b");
    uploadFile();

    expect(await screen.findByLabelText("Группа")).toHaveValue("12 группа");
    expect(screen.queryByText(/нет в файле/i)).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Разобрать выбранную группу" }),
    );
    await user.click(
      await screen.findByRole("button", { name: /Добавить в расписание/i }),
    );
    await user.selectOptions(targetSelect, "group-a");
    await user.click(
      screen.getByRole("button", { name: "Сохранить в расписание группы" }),
    );

    await waitFor(() => {
      expect(mockedApi.importScheduleWorkbook).toHaveBeenCalledWith(
        expect.any(File),
        expect.objectContaining({ target_group_id: "group-a" }),
      );
      expect(mockedApi.createSchedulePair).toHaveBeenCalledWith(
        expect.objectContaining({ group_id: "group-a" }),
      );
    });
  });

  it("previews parsed pairs by day and filters them by week parity", async () => {
    const user = userEvent.setup();
    const lesson = {
      course: 1,
      direction: "09.03.01",
      program: null,
      group: "11 группа",
      subgroup: 1,
      pair_number: 1,
      start_time: "08:30",
      end_time: "10:05",
      teacher: null,
      room: null,
      is_online: false,
      lesson_type: "practice",
      notes: [],
      parsed_by: "regex",
    };
    mockedApi.parseScheduleWorkbook.mockResolvedValue({
      lessons: [
        {
          ...lesson,
          day_of_week: "Понедельник",
          week_parity: "both",
          subject: "Математический анализ",
        },
        {
          ...lesson,
          pair_number: 2,
          start_time: "10:15",
          end_time: "11:50",
          day_of_week: "Вторник",
          week_parity: "numerator",
          subject: "Физическая культура",
        },
      ],
      unresolved_cells: [],
      total_cells_processed: 2,
      regex_parsed_count: 2,
      llm_parsed_count: 0,
      unresolved_count: 0,
    });

    render(
      <ScheduleExcelModal
        open={true}
        groupName="11 группа"
        onClose={onClose}
        onImportComplete={onImportComplete}
      />,
    );

    uploadFile();
    await screen.findByLabelText("Группа");
    await user.click(
      screen.getByRole("button", { name: "Разобрать выбранную группу" }),
    );

    const table = await screen.findByRole("table", {
      name: "Распознанные пары",
    });
    expect(
      within(table).getByRole("columnheader", { name: "Время" }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole("columnheader", {
        name: "Числитель/знаменатель",
      }),
    ).toBeInTheDocument();
    expect(within(table).getByText("Математический анализ")).toBeInTheDocument();
    expect(
      within(table).queryByText("Физическая культура"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Вт" }));
    expect(
      within(table).getByText("Физическая культура"),
    ).toBeInTheDocument();
    expect(
      within(table).queryByText("Математический анализ"),
    ).not.toBeInTheDocument();

    const parityGroup = screen.getByRole("group", { name: "Четность недели" });
    await user.click(
      within(parityGroup).getByRole("button", { name: "Знаменатель" }),
    );
    expect(
      screen.getByText("На этот день ничего не распознано"),
    ).toBeInTheDocument();
  });

  it("highlights LLM-parsed lessons and shows LLM count in summary", async () => {
    const user = userEvent.setup();
    mockedApi.parseScheduleWorkbook.mockResolvedValue({
      lessons: [
        {
          course: 1,
          direction: "ИБ",
          group: "11 группа",
          day_of_week: "Понедельник",
          pair_number: 1,
          start_time: "09:00",
          end_time: "10:30",
          subject: "Дискретная математика",
          teacher: "Петров П.П.",
          room: "305",
          lesson_type: "practice",
          week_parity: "both",
          is_online: false,
          subgroup: null,
          notes: [],
          parsed_by: "llm",
        },
      ],
      unresolved_cells: [],
      total_cells_processed: 1,
      regex_parsed_count: 0,
      llm_parsed_count: 1,
      unresolved_count: 0,
    });

    render(
      <ScheduleExcelModal
        open={true}
        onClose={onClose}
        onImportComplete={onImportComplete}
      />,
    );

    uploadFile();
    await screen.findByLabelText("Группа");
    await user.click(
      screen.getByRole("button", { name: "Разобрать выбранную группу" }),
    );

    expect(await screen.findByText("Распознано ИИ")).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: "Распознанные пары" });
    expect(within(table).getByText("ИИ")).toBeInTheDocument();
  });
});
