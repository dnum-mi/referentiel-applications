import { createPinia } from "pinia";
import { createRouter, createMemoryHistory } from "vue-router";
import { createApp } from "vue";
import { client } from "../../../src/client/client.gen";
import AdminPermsMatrixTab from "../../../src/components/admin/AdminPermsMatrixTab.vue";
import "@gouvfr/dsfr/dist/core/core.main.min.css";
import "@gouvfr/dsfr/dist/component/component.main.min.css";
import "@gouvfr/dsfr/dist/utility/utility.main.min.css";
import "@gouvminint/vue-dsfr/styles";
import "../../../src/main.css";

client.setConfig({ baseUrl: location.origin });
const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:pathMatch(.*)*", component: AdminPermsMatrixTab }] });
createApp(AdminPermsMatrixTab).use(createPinia()).use(router).mount("#app");
