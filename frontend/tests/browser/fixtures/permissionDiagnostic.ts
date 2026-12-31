import { createApp } from "vue";
import { client } from "../../../src/client/client.gen";
import PermissionDiagnosticTab from "../../../src/components/admin/PermissionDiagnosticTab.vue";
import "@gouvfr/dsfr/dist/core/core.main.min.css";
import "@gouvfr/dsfr/dist/component/component.main.min.css";
import "@gouvfr/dsfr/dist/utility/utility.main.min.css";
import "@gouvminint/vue-dsfr/styles";

client.setConfig({ baseUrl: location.origin });
createApp(PermissionDiagnosticTab).mount("#app");
