import { enableAutoUnmount, mount } from "@vue/test-utils";
import type { UserWithPermissions } from "@/client";
import UserPermissionsModal from "./UserPermissionsModal.vue";

enableAutoUnmount(afterEach);
it("ouvre le détail des permissions avec le bon historique et le referme au clic extérieur", async () => {
  const wrapper = mount(UserPermissionsModal, {
    attachTo: document.body,
    props: { user: { id: "membre", email: "membre@example.test" } as UserWithPermissions },
    global: {
      stubs: {
        DsfrModal: {
          props: ["opened", "title"],
          emits: ["close"],
          template:
            '<div v-show="opened" role="dialog">{{title}}<button class="close" @click="$emit(\'close\')">Fermer</button><slot/></div>',
        },
        UserPermissions: true,
        UserPermissionLogHistory: true,
      },
    },
  });
  const button = wrapper.get('[data-testid="admin-user-permissions-btn"]');
  await button.trigger("click");
  expect(wrapper.get('[role="dialog"]').text()).toContain("membre@example.test");
  expect(wrapper.getComponent({ name: "UserPermissionLogHistory" }).props("userId")).toBe("membre");
  await wrapper.get(".close").trigger("click");
  expect(wrapper.get('[role="dialog"]').isVisible()).toBe(false);
  await button.trigger("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  document.body.click();
  await vi.waitFor(() => expect(wrapper.get('[role="dialog"]').isVisible()).toBe(false));
});
