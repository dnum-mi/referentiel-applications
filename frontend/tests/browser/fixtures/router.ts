import { createMemoryHistory, createRouter } from "vue-router";

export default createRouter({ history: createMemoryHistory(), routes: [] });

export function setPageTitle(title: string) {
  document.title = title;
}
