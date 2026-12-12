import "@testing-library/jest-dom";

// Tests that drive React roots directly (hydrateRoot/act) need this flag too.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;
