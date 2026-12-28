import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, ref } from "vue";
import { allFalsePermissions } from "./role-permissions.fixture";
import RolePermissionsMatrix from "./RolePermissionsMatrix.vue";

const { getMatrix, updateMatrix } = vi.hoisted(() => ({ getMatrix: vi.fn(), updateMatrix: vi.fn() }));
vi.mock("@/api", () => ({ default: { roleTypeControllerGetMatrix: getMatrix, roleTypeControllerUpdateMatrix: updateMatrix } }));

const roles = [
  {
    id: "ssi",
    revision: "v1",
    code: "SSI",
    label: "Sécurité",
    actorTypes: [
      { id: "rssi", label: "Sécurité SI", code: "RSSI" },
      { id: "default", label: "Par défaut", isDefault: true },
    ],
    permissions: { ...allFalsePermissions, AppRead: true, DataWrite: true, ComplianceRead: true, ComplianceWrite: true, LinkWrite: true },
  },
  {
    id: "free",
    revision: "v2",
    code: "LEGACY_a885e7e7aeff2b3a724e62b72ab303df",
    label: "Libre",
    actorTypes: [],
    permissions: allFalsePermissions,
  },
];
const success = { response: { ok: true }, data: roles };
const save = '[data-testid="role-matrix-save"]';
const confirm = '[data-testid="role-matrix-confirm"]';
const conflict = { response: { ok: false, status: 409 } };
const cancel = '[data-testid="role-matrix-cancel"]';
const control = (id: string) => `#matrix-${id}`;
const host = defineComponent({
  components: { RolePermissionsMatrix },
  setup: () => ({ active: ref(true) }),
  template: "<KeepAlive><RolePermissionsMatrix v-if='active' /></KeepAlive>",
});
async function render() {
  const wrapper = mount(host, {
    global: {
      stubs: {
        ActorTypePermissions: true,
        DsfrModal: { name: "DsfrModal", props: ["opened"], template: `<div :role="opened ? 'dialog' : null"><slot /></div>` },
      },
    },
  });
  await flushPromises();
  return wrapper;
}

enableAutoUnmount(afterEach);
beforeEach(() => {
  updateMatrix.mockReset();
  getMatrix.mockReset().mockResolvedValue(success);
});

it("ouvre les droits hérités depuis le type associé et conserve le brouillon à la fermeture", async () => {
  const wrapper = await render();
  await wrapper.get(control("ssi-App")).setValue("Write");
  await wrapper.get('[data-testid="role-matrix-actor-rssi"]').trigger("click");
  const actor = wrapper.getComponent({ name: "ActorTypePermissions" });
  expect(actor.props("actorTypeId")).toBe("rssi");
  wrapper
    .findAllComponents({ name: "DsfrModal" })
    .find((modal) => modal.props("opened"))!
    .vm.$emit("close");
  await flushPromises();
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  expect(wrapper.get(control("ssi-App")).element).toHaveValue("Write");
});

it("affiche les dix domaines, prévisualise les seules différences et restaure les droits d’origine", async () => {
  const wrapper = await render();
  expect(getMatrix).toHaveBeenCalledOnce();
  expect(wrapper.findAll("tbody tr")).toHaveLength(2);
  expect(wrapper.findAll("tbody td")).toHaveLength(20);
  const header = wrapper.get('[data-testid="role-matrix-row-ssi"] th');
  expect(header.get("strong").text()).toBe("Sécurité");
  expect(header.text()).toContain("(SSI)");
  expect(header.findAll("li").map((item) => item.text())).toEqual(["Sécurité SI (RSSI)", "Par défaut"]);
  expect(wrapper.text()).toContain("Aucun type d’acteur associé");
  const link = wrapper.get('[data-testid="role-matrix-ssi-Link"]');
  expect(link.text()).toContain("Écriture seule (historique)");
  expect(link.get("select").element).toHaveValue("");
  expect(link.get("option:checked").text()).toBe("W");
  for (const domain of ["App", "Data"]) {
    const select = wrapper.get(control(`free-${domain}`));
    expect(select.element).toHaveValue("none");
    await select.setValue("Read");
    expect(select.element).toHaveValue("Read");
  }
  await wrapper.get(control("ssi-Compliance")).setValue("none");
  expect(wrapper.text()).toContain("3 modifications en attente sur 2 rôles");
  await wrapper.get(save).trigger("click");
  const preview = wrapper.get('[role="dialog"]');
  expect(wrapper.text()).not.toContain("LEGACY_");
  expect(preview.text()).toContain("utilisateurs sans affectation");
  expect(preview.text()).toContain("Aucun type d’acteur associé");
  expect(preview.text()).toContain("Lecture et écriture → Aucun droit");
  expect(preview.findAll("tbody tr")).toHaveLength(3);
  expect(preview.text()).not.toContain("Liens externes");
  await preview.get('[data-testid="role-matrix-back"]').trigger("click");
  expect(wrapper.get(control("free-App")).element).toHaveValue("Read");
  expect(link.text()).toContain("Écriture seule (historique)");
  expect(wrapper.get(control("ssi-Data")).find('option[value="none"]').exists()).toBe(false);
  await wrapper.get(control("ssi-Data")).setValue("Read");
  expect(wrapper.get(control("ssi-Data")).element).toHaveValue("Read");
  await wrapper.get(control("ssi-Link")).setValue("none");
  expect(link.text()).not.toContain("Écriture seule (historique)");
  await wrapper.get(cancel).trigger("click");
  expect(link.get("select").element).toHaveValue("");
  expect(link.get("option:checked").text()).toBe("W");
  expect(wrapper.get('[data-testid="role-matrix-ssi-Data"]').text()).toContain("Écriture seule (historique)");
  expect(wrapper.get(control("free-App")).element).toHaveValue("none");
  expect(wrapper.get(save).attributes("disabled")).toBeDefined();
  expect(roles[0].permissions.ComplianceWrite).toBe(true);
  expect(updateMatrix).not.toHaveBeenCalled();
});

it("révèle toute la cellule au focus clavier sans déplacer la vue au clic", async () => {
  const wrapper = await render();
  const table = wrapper.get<HTMLTableElement>('[data-testid="role-matrix-table"]');
  expect(table.element.tabIndex).toBe(-1);
  expect(table.attributes("aria-describedby")).toBe("role-matrix-legend");
  const cell = wrapper.get<HTMLElement>('[data-testid="role-matrix-ssi-Link"] .permission-cell');
  const input = cell.get("select");
  expect(input.element.tabIndex).toBe(0);
  cell.element.scrollIntoView = vi.fn();
  const matches = vi.spyOn(input.element, "matches");
  matches.mockReturnValue(false);
  await input.trigger("focusin");
  expect(cell.element.scrollIntoView).not.toHaveBeenCalled();
  matches.mockReturnValue(true);
  await input.trigger("focusin");
  expect(cell.element.scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  matches.mockRestore();
});

it("active la lecture avec l’écriture et protège les lectures obligatoires", async () => {
  const wrapper = await render();
  expect(
    wrapper
      .get(control("ssi-App"))
      .findAll("option")
      .map((o) => o.text()),
  ).toEqual(["Lecture", "Écriture"]);
  const cell = wrapper.get('[data-testid="role-matrix-free-Link"]');
  expect(cell.findAll("option").map((l) => l.text())).toEqual(["Rien", "Lecture", "Écriture"]);
  expect(cell.get("label").text()).toBe("Liens externes, Libre");
  await wrapper.get(control("free-Link")).setValue("Write");
  await wrapper.get(save).trigger("click");
  expect(wrapper.get('[role="dialog"]').text()).toContain("Aucun droit → Lecture et écriture");
  await wrapper.get('[data-testid="role-matrix-back"]').trigger("click");
  await wrapper.get(control("free-Link")).setValue("Read");
  expect(wrapper.get(control("free-Link")).element).toHaveValue("Read");
  await wrapper.get(control("free-Link")).setValue("none");
  expect(wrapper.get(save).element).toBeDisabled();
  await wrapper.get(control("ssi-Link")).setValue("Write");
  await wrapper.get(save).trigger("click");
  expect(wrapper.get('[role="dialog"]').text()).toContain("Écriture seule → Lecture et écriture");
});

it("limite l’historique à la lecture et propose les cinq niveaux de signalement", async () => {
  const wrapper = await render();
  const metadata = wrapper.get(control("free-Metadata"));
  expect(metadata.findAll("option").map((option) => option.text())).toEqual(["Rien", "Lecture"]);
  await metadata.setValue("Read");
  expect(metadata.element).toHaveValue("Read");
  expect(wrapper.text()).toContain("1 modification en attente sur 1 rôle");
  await wrapper.get(control("free-Metadata")).setValue("none");
  expect(metadata.element).toHaveValue("none");
  expect(wrapper.get(save).attributes("disabled")).toBeDefined();
  const report = wrapper.get(control("free-Report"));
  expect(report.findAll("option").map((o) => o.text())).toEqual(["Rien", "Lecture", "Publication", "Lecture et publication", "Gestion"]);
  await report.setValue("Manage");
  await wrapper.get(save).trigger("click");
  expect(wrapper.get('[role="dialog"]').text()).toContain("Aucun droit → Gestion complète");
  wrapper.getComponent({ name: "DsfrModal" }).vm.$emit("close");
  await flushPromises();
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  await wrapper.get(cancel).trigger("click");
  expect(report.element).toHaveValue("none");
});

it.each([
  ["Read", "Lecture"],
  ["Post", "Publication"],
  ["ReadPost", "Lecture, Publication"],
])("distingue les droits de signalement %s et retire la gestion", async (value, label) => {
  const wrapper = await render();
  const report = wrapper.get(control("free-Report"));
  await report.setValue("Manage");
  await report.setValue(value);
  expect(report.element).toHaveValue(value);
  await wrapper.get(save).trigger("click");
  expect(wrapper.get('[role="dialog"] [data-testid="role-perm-value-Report"]').text()).toBe("Aucun droit → " + label);
  await wrapper.get('[data-testid="role-matrix-back"]').trigger("click");
  await report.setValue("none");
  expect(wrapper.get(save).element).toBeDisabled();
});

it.each([
  [false, false, "Gestion seule"],
  [true, false, "Gestion et lecture"],
  [false, true, "Gestion et publication"],
] as const)("préserve la gestion historique des signalements (%s, %s)", async (ReportRead, ReportPost, label) => {
  const permissions = { ...allFalsePermissions, ReportRead, ReportPost, ReportManage: true };
  getMatrix.mockResolvedValueOnce({ response: { ok: true }, data: [{ ...roles[1], permissions }] });
  const wrapper = await render();
  const cell = wrapper.get('[data-testid="role-matrix-free-Report"]');
  expect(cell.text()).toContain(label);
  expect(cell.get("option:checked").element).toBeDisabled();
  await cell.get("select").trigger("change");
  expect(wrapper.get(save).element).toBeDisabled();
  await cell.get("select").setValue("Manage");
  expect(cell.text()).not.toContain(label);
  await wrapper.get(cancel).trigger("click");
  expect(cell.text()).toContain(label);
});

it("masque les données périmées, conserve le brouillon au réessai et ferme l’aperçu au changement d’onglet", async () => {
  const wrapper = await render();
  await wrapper.get(control("ssi-App")).setValue("Write");
  await wrapper.get(save).trigger("click");
  wrapper.vm.active = false;
  await flushPromises();
  getMatrix.mockResolvedValueOnce({ response: { ok: false } });
  wrapper.vm.active = true;
  await flushPromises();
  expect(wrapper.find("table").exists()).toBe(false);
  getMatrix.mockResolvedValueOnce({
    response: { ok: true },
    data: [{ ...roles[0], permissions: allFalsePermissions }],
  });
  await wrapper.get('[data-testid="role-matrix-retry"]').trigger("click");
  await flushPromises();
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  expect(wrapper.get(control("ssi-App")).element).toHaveValue("Write");
  expect(getMatrix).toHaveBeenCalledTimes(3);
});

it("distingue la liste vide d’un échec de transport", async () => {
  getMatrix.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ response: { ok: true }, data: [] });
  const wrapper = await render();
  expect(wrapper.get('[role="alert"]').text()).toContain("Impossible de charger");
  await wrapper.get('[data-testid="role-matrix-retry"]').trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("Aucun rôle enregistré.");
});

it("confirme les deux rôles en une requête et empêche le double enregistrement", async () => {
  const wrapper = await render();
  await wrapper.get(control("ssi-Compliance")).setValue("Read");
  await wrapper.get(control("free-Hosting")).setValue("Write");
  await wrapper.get(save).trigger("click");
  expect(wrapper.get('[role="dialog"]').text()).toContain("Profil par défaut");
  let finish: (value: unknown) => void;
  updateMatrix.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const button = wrapper.get(confirm);
  await Promise.all([button.trigger("click"), button.trigger("click")]);
  expect(button.element).toBeDisabled();
  wrapper.getComponent({ name: "DsfrModal" }).vm.$emit("close");
  await flushPromises();
  expect(wrapper.find('[role="dialog"]').exists()).toBe(true);
  expect(updateMatrix).toHaveBeenCalledOnce();
  expect(updateMatrix).toHaveBeenCalledWith({
    body: {
      changes: [
        { roleTypeId: "ssi", revision: "v1", permissions: { ComplianceRead: true, ComplianceWrite: false } },
        { roleTypeId: "free", revision: "v2", permissions: { HostingRead: true, HostingWrite: true } },
      ],
    },
  });
  finish!({
    response: { ok: true },
    data: [
      { ...roles[0], revision: "v3", permissions: { ...roles[0].permissions, ComplianceWrite: false } },
      { ...roles[1], revision: "v4", permissions: { ...allFalsePermissions, HostingRead: true, HostingWrite: true } },
    ],
  });
  await flushPromises();
  expect(wrapper.get('[data-testid="role-matrix-status"]').text()).toContain("enregistrées");
  expect(wrapper.get(save).element).toBeDisabled();
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  expect(wrapper.get(control("ssi-Compliance")).element).toHaveValue("Read");
  expect(wrapper.get(control("free-Hosting")).element).toHaveValue("Write");
});

it("actualise les rattachements et les différences sans reconfirmer automatiquement un seul rôle", async () => {
  const wrapper = await render();
  await wrapper.get(control("free-Link")).setValue("Write");
  await wrapper.get(control("free-Metadata")).setValue("Read");
  await wrapper.get(save).trigger("click");
  const refreshed = {
    ...roles[1],
    revision: "v3",
    actorTypes: [{ id: "new", label: "Nouveau type" }],
    permissions: { ...allFalsePermissions, LinkRead: true, MetadataRead: true },
  };
  getMatrix.mockResolvedValueOnce({ ...success, data: [roles[0], refreshed] });
  updateMatrix
    .mockResolvedValueOnce(conflict)
    .mockResolvedValueOnce({ ...success, data: [{ ...refreshed, permissions: { ...refreshed.permissions, LinkWrite: true } }] });
  await wrapper.get(confirm).trigger("click");
  await flushPromises();
  expect(updateMatrix).toHaveBeenCalledOnce();
  const preview = wrapper.get('[role="dialog"]');
  expect(preview.get('[role="alert"]').text()).toContain("aperçu actualisé");
  expect(preview.text()).toContain("Nouveau type");
  expect(preview.text()).toContain("Lecture seule → Lecture et écriture");
  expect(preview.findAll("tbody tr")).toHaveLength(1);
  await wrapper.get(confirm).trigger("click");
  await flushPromises();
  expect(updateMatrix).toHaveBeenLastCalledWith({
    body: { changes: [{ roleTypeId: "free", revision: "v3", permissions: { LinkRead: true, LinkWrite: true } }] },
  });
  expect(wrapper.get(save).element).toBeDisabled();
  expect(wrapper.get(control("free-Metadata")).element).toHaveValue("Read");
});

it("ferme l’aperçu si la modification a déjà été appliquée", async () => {
  const wrapper = await render();
  await wrapper.get(control("free-Metadata")).setValue("Read");
  await wrapper.get(save).trigger("click");
  updateMatrix.mockResolvedValueOnce(conflict);
  getMatrix.mockResolvedValueOnce({ ...success, data: [{ ...roles[1], permissions: { ...allFalsePermissions, MetadataRead: true } }] });
  await wrapper.get(confirm).trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("Aucune modification ne reste");
  expect(wrapper.get(save).element).toBeDisabled();
  expect(wrapper.find(confirm).exists()).toBe(false);
});

it("conserve le brouillon après un refus et interdit la confirmation si la relecture échoue", async () => {
  const wrapper = await render();
  await wrapper.get(control("free-Metadata")).setValue("Read");
  await wrapper.get(save).trigger("click");
  updateMatrix.mockResolvedValueOnce({ response: { ok: false, status: 400 } }).mockResolvedValueOnce(conflict);
  await wrapper.get(confirm).trigger("click");
  await flushPromises();
  expect(wrapper.get('[role="alert"]').text()).toContain("saisie est conservée");
  getMatrix.mockRejectedValueOnce(new Error());
  await wrapper.get(confirm).trigger("click");
  await flushPromises();
  expect(wrapper.find(confirm).exists()).toBe(false);
  await wrapper.get('[data-testid="role-matrix-retry"]').trigger("click");
  await flushPromises();
  expect(wrapper.get(control("free-Metadata")).element).toHaveValue("Read");
});

it.each(["succès", "échec"])("ignore la lecture lancée avant le changement de rattachement (%s)", async (outcome) => {
  const pending = Promise.withResolvers<typeof success>();
  getMatrix.mockReturnValueOnce(pending.promise);
  const wrapper = await render();
  wrapper.vm.active = false;
  await flushPromises();
  getMatrix.mockResolvedValueOnce({ ...success, data: [roles[1]] });
  wrapper.vm.active = true;
  await flushPromises();
  if (outcome === "succès") pending.resolve(success);
  else pending.reject(new Error("lecture périmée"));
  await flushPromises();
  expect(wrapper.find("table").exists()).toBe(true);
  expect(wrapper.find(control("ssi-App")).exists()).toBe(false);
});

it.each(["ssi", "supprimé"])("place le focus sur le rôle demandé ou signale son absence (%s)", async (targetRoleId) => {
  const wrapper = mount(RolePermissionsMatrix, {
    attachTo: document.body,
    props: { targetRoleId },
    global: { stubs: { DsfrModal: true } },
  });
  const scroll = vi.fn();
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = scroll;
  try {
    await flushPromises();
    if (targetRoleId === "ssi") {
      expect(wrapper.get("#matrix-role-ssi").element).toHaveFocus();
      expect(scroll).toHaveBeenCalledWith({ block: "center", inline: "nearest" });
    } else {
      const status = wrapper.get('[data-testid="role-matrix-status"]');
      expect(status.element).toHaveFocus();
      expect(status.text()).toContain("ne figure plus");
    }
  } finally {
    HTMLElement.prototype.scrollIntoView = original;
  }
});

it("distingue les rôles migrés homonymes dans les lignes, les noms accessibles et l’aperçu", async () => {
  const migrated = ["a", "b"].map((id) => ({ ...roles[1], id, code: "LEGACY_" + id.repeat(32) }));
  getMatrix.mockResolvedValueOnce({ ...success, data: migrated });
  const wrapper = await render();
  for (const { id, code } of migrated) {
    expect(wrapper.get(`[data-testid="role-matrix-row-${id}"] th`).text()).toContain(code);
    expect(wrapper.get(`label[for="matrix-${id}-Compliance"]`).text()).toContain(code);
    await wrapper.get(control(`${id}-Compliance`)).setValue("Read");
  }
  await wrapper.get(save).trigger("click");
  expect(wrapper.findAll('[role="dialog"] h3').map((h) => h.text())).toEqual(migrated.map(({ label, code }) => `${label} (${code})`));
});

it("retire définitivement une cellule appliquée ailleurs et conserve le reste du brouillon après deux réactivations", async () => {
  const wrapper = await render();
  await wrapper.get(control("free-Compliance")).setValue("Write");
  await wrapper.get(control("free-Hosting")).setValue("Read");
  for (const applied of [true, false]) {
    wrapper.vm.active = false;
    await flushPromises();
    getMatrix.mockResolvedValueOnce({
      ...success,
      data: [{ ...roles[1], permissions: { ...allFalsePermissions, ComplianceRead: applied, ComplianceWrite: applied } }],
    });
    wrapper.vm.active = true;
    await flushPromises();
    expect(wrapper.get(control("free-Compliance")).element).toHaveValue(applied ? "Write" : "none");
    expect(wrapper.get(control("free-Hosting")).element).toHaveValue("Read");
    expect(wrapper.text()).toContain("1 modification en attente sur 1 rôle");
  }
});
