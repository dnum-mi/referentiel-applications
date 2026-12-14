import { Permission, Roles } from "@/client/types.gen";
import { PERMISSIONS_LABELS, RolesOptions, RolesWording } from "./roles-utils";

it("associe à chaque code du contrat son libellé et conserve l’ordre du sélecteur de rôles", () => {
  expect(Object.keys(PERMISSIONS_LABELS).sort()).toEqual(Object.values(Permission).sort());
  expect(Object.keys(RolesWording).sort()).toEqual(Object.values(Roles).sort());
  expect(PERMISSIONS_LABELS.AppList).toBe("Voir la liste des applications");
  expect(PERMISSIONS_LABELS.MDITList).toBe("Voir la liste des MDIT");
  expect(RolesOptions.map(({ value, label }) => [value, label])).toEqual([
    ["VISITOR", "Utilisateur"],
    ["READER", "Lecture totale"],
    ["CONTRIBUTOR", "Écriture totale"],
    ["ADMIN", "Administrateur"],
  ]);
});
