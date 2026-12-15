import { mount } from "@vue/test-utils";
import UserPermissionList from "./UserPermissionList.vue";

it("structure les permissions en liste sans modifier leurs libellés", () => {
  const wrapper = mount(UserPermissionList, {
    props: {
      label: "Permissions",
      permissions: ["ColumnRead", "MDITList", "OrganizationManage", "AppList", "CreateApplication", "TechnologyList"],
    },
  });
  const items = wrapper.findAll("ul.fr-tags-group > li");
  expect(items.map((item) => item.text())).toEqual([
    "Voir toutes les colonnes personnalisées",
    "Voir la liste des MDIT",
    "Gérer l'organisation",
    "Voir la liste des applications",
    "Créer une application",
    "Consulter les technologies",
  ]);
  expect(wrapper.get("ul").element.children).toHaveLength(6);
  wrapper.unmount();
});

it("conserve l’état sans permission sans créer de liste vide", () => {
  const wrapper = mount(UserPermissionList, { props: { label: "Permissions", permissions: [] } });
  expect(wrapper.find("ul").exists()).toBe(false);
  expect(wrapper.text()).toContain("Aucune permission.");
  wrapper.unmount();
});
