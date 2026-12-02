import { plainToInstance } from "class-transformer";
import { OrganizationFilterDto } from "./filters.dto";

it("transforme les indicateurs de recherche des organismes", () => {
  expect(
    plainToInstance(OrganizationFilterDto, {
      withAncestors: "1",
      usedOnly: "",
    }),
  ).toMatchObject({ withAncestors: true, usedOnly: false });
});
