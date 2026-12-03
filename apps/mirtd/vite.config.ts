import { defineConfig } from "vite-plus";

// mirtd's tests spawn real child processes, so they keep their own config instead of the root's.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    testTimeout: 15_000,
    pool: "forks",
  },
});
