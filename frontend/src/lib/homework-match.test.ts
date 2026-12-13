import { apiHomework, apiPair } from "./test-fixtures";

import { assignHomeworks } from "./homework-match";

const theoryTuesday = apiPair({
  id: "pair-tue",
  subject: "Теория информации",
  day_of_week: "Вторник",
  pair_number: 1,
  lesson_type: "practice",
});

const theoryThursday = apiPair({
  id: "pair-thu",
  subject: "Теория информации",
  day_of_week: "Четверг",
  pair_number: 3,
  lesson_type: "practice",
});

describe("assignHomeworks", () => {
  it("puts a dated homework only on the lesson of that exact date", () => {
    const homework = apiHomework({
      id: "hw",
      schedule_pair_id: "pair-tue",
      lesson_date: "2026-12-22",
      deadline: "2026-12-22T12:00:00Z",
    });

    const assigned = assignHomeworks(
      [
        { pair: theoryTuesday, date: "2026-12-22" },
        { pair: theoryThursday, date: "2026-12-24" },
      ],
      [homework],
    );

    expect(assigned.get("pair-tue")?.id).toBe("hw");
    expect(assigned.get("pair-thu")).toBeUndefined();
  });

  it("does not repeat a dated homework on the same pair in another week", () => {
    const homework = apiHomework({
      id: "hw",
      schedule_pair_id: "pair-tue",
      lesson_date: "2026-12-22",
    });

    const assigned = assignHomeworks(
      [
        { pair: theoryTuesday, date: "2026-12-22" },
        { pair: theoryTuesday, date: "2026-12-29" },
      ],
      [homework],
    );

    expect(assigned.get("pair-tue")?.id).toBe("hw");
    expect(assigned.size).toBe(1);
  });

  it("keeps legacy homework inside the week of its deadline", () => {
    const homework = apiHomework({
      id: "hw-legacy",
      schedule_pair_id: "pair-tue",
      deadline: "2026-12-03T12:00:00Z",
    });

    const assigned = assignHomeworks(
      [
        { pair: theoryTuesday, date: "2026-12-01" },
        { pair: theoryThursday, date: "2026-12-03" },
        { pair: theoryTuesday, date: "2026-12-24" },
      ],
      [homework],
    );

    expect(assigned.get("pair-tue")?.id).toBe("hw-legacy");
    expect(assigned.size).toBe(1);
  });

  it("attaches an unbound homework to a single pair of its week", () => {
    const lecture = apiPair({
      id: "pair-lecture",
      subject: "Теория информации",
      day_of_week: "Понедельник",
      pair_number: 1,
      lesson_type: "lecture",
    });
    const practice = apiPair({
      id: "pair-practice",
      subject: "Теория информации",
      day_of_week: "Среда",
      pair_number: 2,
      lesson_type: "practice",
    });
    const homework = apiHomework({
      id: "hw-bot",
      schedule_pair_id: null,
      subject: "Теория информации",
      deadline: "2026-12-24T12:00:00Z",
    });

    const assigned = assignHomeworks(
      [
        { pair: practice, date: "2026-12-23" },
        { pair: lecture, date: "2026-12-21" },
      ],
      [homework],
    );

    expect(assigned.get("pair-lecture")?.id).toBe("hw-bot");
    expect(assigned.get("pair-practice")).toBeUndefined();
    expect(assigned.size).toBe(1);
  });

  it("ignores personal, unapproved and other-subject homework", () => {
    const homework = [
      apiHomework({ id: "personal", is_personal: true, lesson_date: "2026-12-22" }),
      apiHomework({ id: "pending", status: "pending_approval", lesson_date: "2026-12-22" }),
      apiHomework({ id: "other", subject: "Физика", lesson_date: "2026-12-22" }),
    ];

    const assigned = assignHomeworks([{ pair: theoryTuesday, date: "2026-12-22" }], homework);

    expect(assigned.size).toBe(0);
  });

  it("matches homework only to its own subgroup", () => {
    const subgroupTwo = apiPair({ ...theoryTuesday, id: "pair-sub2", subgroup: 2 });
    const homework = apiHomework({
      id: "hw-sub1",
      schedule_pair_id: "pair-sub2",
      subgroup: 1,
      lesson_date: "2026-12-22",
    });

    const assigned = assignHomeworks(
      [
        { pair: theoryTuesday, date: "2026-12-22" },
        { pair: subgroupTwo, date: "2026-12-22" },
      ],
      [homework],
    );

    expect(assigned.size).toBe(0);
  });
});
