import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react-native";
import App from "./App";

// Enable React act environment for testing
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WAIT_OPTS = { timeout: 5000 };

async function loginAsMockStudent(): Promise<void> {
  await fireEvent.press(screen.getByTestId("login-button"));
  await waitFor(() => {
    expect(screen.getByText(/Группа ИУ5-11Б/)).toBeTruthy();
  }, WAIT_OPTS);
}

beforeEach(() => {
  // Tests must not depend on a locally running backend: the app falls back to mock data.
  globalThis.fetch = jest.fn().mockRejectedValue(new Error("network disabled in tests"));
});

describe("Mobile App (Zeta) - Iteration 1 & 2", () => {
  it("renders login screen initially with Telegram button", async () => {
    await render(<App />);

    expect(screen.getByText("Zeta")).toBeTruthy();
    expect(screen.getByText("Система учёта домашних заданий ФКН")).toBeTruthy();
    expect(screen.getByText("Войти через Telegram")).toBeTruthy();
  });

  it("logs in successfully and shows schedule screen", async () => {
    await render(<App />);

    const loginButton = screen.getByTestId("login-button");
    await fireEvent.press(loginButton);

    await waitFor(() => {
      expect(screen.getByText(/Группа ИУ5-11Б/)).toBeTruthy();
      expect(screen.getByText(/Иван Иванов/)).toBeTruthy();
    }, WAIT_OPTS);

    // Переключаемся на понедельник (в демо-расписании пары заполнены с Пн по Пт)
    await waitFor(() => {
      expect(screen.getByTestId("day-btn-monday")).toBeTruthy();
    }, WAIT_OPTS);
    await fireEvent.press(screen.getByTestId("day-btn-monday"));

    await waitFor(() => {
      expect(screen.getByText("Математический анализ")).toBeTruthy();
      expect(screen.getByText("Программирование на C++ (Лаб)")).toBeTruthy();
    }, WAIT_OPTS);
  });

  it("switches subgroup and updates schedule pairs", async () => {
    await render(<App />);

    await loginAsMockStudent();
    await fireEvent.press(screen.getByTestId("day-btn-monday"));

    // Переключаем на подгруппу 2
    const subgroup2Btn = screen.getByTestId("subgroup-btn-2");
    await fireEvent.press(subgroup2Btn);

    await waitFor(() => {
      // Для подгруппы 2 вместо C++ должен быть Иностранный язык
      expect(screen.getByText("Иностранный язык")).toBeTruthy();
      expect(screen.queryByText("Программирование на C++ (Лаб)")).toBeNull();
    }, WAIT_OPTS);
  });

  it("displays homework badges and week-strip dots in schedule (S-07)", async () => {
    await render(<App />);

    await loginAsMockStudent();
    await fireEvent.press(screen.getByTestId("day-btn-monday"));

    // Проверяем наличие индикатора ДЗ на понедельнике
    await waitFor(() => {
      expect(screen.getByTestId("hw-dot-monday")).toBeTruthy();
    }, WAIT_OPTS);

    // Проверяем отображение бейджа ДЗ на карточке матанализа
    await waitFor(() => {
      expect(
        screen.getByText("📝 ДЗ: № 14.1–14.8 из задачника Демидовича")
      ).toBeTruthy();
    }, WAIT_OPTS);
  });

  it("displays homework list with deadlines and filters by subgroup (S-07)", async () => {
    await render(<App />);

    await loginAsMockStudent();

    // Переключаемся на вкладку ДЗ
    await fireEvent.press(screen.getByTestId("tab-homework"));

    await waitFor(() => {
      expect(screen.getByText("Домашние задания")).toBeTruthy();
      expect(screen.getByText("Демидович: ряды Тейлора")).toBeTruthy();
      expect(
        screen.getByText("Лабораторная 3: Красно-чёрное дерево")
      ).toBeTruthy();
    }, WAIT_OPTS);

    // Переключаем подгруппу на 2
    await fireEvent.press(screen.getByTestId("hw-subgroup-btn-2"));

    await waitFor(() => {
      expect(screen.getByText("Unit 4: Technical Presentation")).toBeTruthy();
      expect(
        screen.queryByText("Лабораторная 3: Красно-чёрное дерево")
      ).toBeNull();
    }, WAIT_OPTS);
  });

  it("switches tabs between schedule, homework and profile", async () => {
    await render(<App />);

    await loginAsMockStudent();

    // Переключаемся на вкладку ДЗ
    await fireEvent.press(screen.getByTestId("tab-homework"));
    await waitFor(() => {
      expect(screen.getByText("Домашние задания")).toBeTruthy();
    }, WAIT_OPTS);

    // Переключаемся на вкладку Профиль
    await fireEvent.press(screen.getByTestId("tab-profile"));
    await waitFor(() => {
      expect(screen.getByText("Telegram ID")).toBeTruthy();
      expect(screen.getByText("student_101")).toBeTruthy();
      expect(screen.getByText("Выйти из аккаунта")).toBeTruthy();
    }, WAIT_OPTS);
  });

  it("logs out and returns to login screen", async () => {
    await render(<App />);

    await loginAsMockStudent();

    // Идём в профиль и жмём выход
    await fireEvent.press(screen.getByTestId("tab-profile"));

    await waitFor(() => {
      expect(screen.getByTestId("logout-button")).toBeTruthy();
    }, WAIT_OPTS);

    await fireEvent.press(screen.getByTestId("logout-button"));

    await waitFor(() => {
      expect(screen.getByText("Войти через Telegram")).toBeTruthy();
      expect(screen.queryByText(/Группа ИУ5-11Б/)).toBeNull();
    }, WAIT_OPTS);
  });
});
