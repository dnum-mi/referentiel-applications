import { mount } from "@vue/test-utils";
import type { EmailLogDto } from "@/client/types.gen";
import EmailPreviewModal from "./EmailPreviewModal.vue";

it("affiche une copie structurée et garde le HTML archivé et le sandbox inchangés", () => {
  const log: EmailLogDto = {
    id: "email-1",
    to: "agent@example.fr",
    subject: "Vos droits",
    sentAt: new Date("2026-10-12T10:00:00Z"),
    wasSent: true,
    html: '<html lang="fr"><body><table role="presentation" width="100%" border="0"><tr><td>Vos droits ont changé.</td></tr></table></body></html>',
    text: "Vos droits ont changé.",
  };
  const original = log.html;
  const wrapper = mount(EmailPreviewModal, {
    props: { log, opened: false },
    global: { stubs: { Teleport: true, DsfrModal: { template: "<div><slot /></div>" } } },
  });
  const frame = wrapper.get("iframe");
  expect(frame.attributes("sandbox")).toBe("");
  expect(frame.attributes("title")).toBe("Contenu de l'e-mail");
  expect(frame.attributes("srcdoc")).toContain("<main>");
  expect(frame.attributes("srcdoc")).not.toContain('border="0"');
  expect(log.html).toBe(original);
  wrapper.unmount();
});
it("distingue un brouillon d’un message envoyé et accepte l’absence de sélection", async () => {
  const w = mount(EmailPreviewModal, {
    props: { log: null, opened: false },
    global: { stubs: { Teleport: true, DsfrModal: { name: "DsfrModal", emits: ["close"], template: "<div><slot/></div>" } } },
  });
  expect(w.find("iframe").exists()).toBe(false);
  await w.setProps({
    opened: true,
    log: { id: "draft", to: "a@example.org", subject: "Bilan", sentAt: new Date(), wasSent: false, html: "<p>Bilan</p>", text: "Bilan" },
  });
  expect(w.text()).toContain("Généré le");
  expect(w.text()).toContain("Non envoyé");
  w.getComponent({ name: "DsfrModal" }).vm.$emit("close");
  expect(w.emitted("close")).toHaveLength(1);
  w.unmount();
});
