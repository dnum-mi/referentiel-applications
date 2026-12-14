import { enableAutoUnmount, mount } from "@vue/test-utils";
import { Permission, type UserWithPermissions } from "@/client";
import UserPermissions from "./UserPermissions.vue";

enableAutoUnmount(afterEach);
it("distingue les droits du rôle, les droits supplémentaires et la session limitée", async () => {
  const user = { role: "READER" } as UserWithPermissions;
  const wrapper = mount(UserPermissions, {
    props: { user },
    global: { stubs: { UserPermissionList: { props: ["permissions", "label"], template: '<p>{{label}} {{permissions.join(",")}}</p>' } } },
  });
  expect(wrapper.text()).toContain("Permissions accordées par le rôle sur Tout");
  await wrapper.setProps({
    user: {
      ...user,
      scopeOrganization: { id: "org", path: "Services", url: null, sigle: null, parentId: null, businessDivisionId: null },
      permissions: [Permission.APP_READ],
      additionalPermissions: [Permission.BETA_FEATURES],
    } as UserWithPermissions,
  });
  expect(wrapper.text()).toContain("rôle sur Services " + Permission.APP_READ);
  expect(wrapper.text()).toContain("supplémentaires " + Permission.BETA_FEATURES);
  await wrapper.setProps({ user: { ...user, authLevel: { downgraded: true } } as UserWithPermissions });
  expect(wrapper.text()).toContain("Droits limités");
  expect(wrapper.text()).toContain("Permissions effectives");
  expect(wrapper.text()).not.toContain("accordées par le rôle");
});
