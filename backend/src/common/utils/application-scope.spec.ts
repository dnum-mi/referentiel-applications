import { ForbiddenException } from "@nestjs/common";
import { Roles } from "@prisma/client";
import { DELEGATED_AUTH } from "src/permissions/delegated-auth";
import { IMPERSONATION_AUTH } from "src/permissions/impersonation-auth";
import type { Requestor } from "src/user/entities/user.entity";
import {
  applicationScopeWhere,
  organizationApplicationsWhere,
} from "./application-scope";

const scope = { id: "org", path: "/SG" };
const reader = {
  role: Roles.READER,
  scopeOrganization: scope,
  scopeOrganizationId: scope.id,
} as Requestor;
const admin = { ...reader, role: Roles.ADMIN };

describe("Visibilité administrative des applications", () => {
  it("préserve les droits du lecteur et de l'administrateur global", () => {
    expect(applicationScopeWhere(reader)).toBeUndefined();
    expect(
      applicationScopeWhere({ role: Roles.ADMIN } as Requestor),
    ).toBeUndefined();
    expect(
      applicationScopeWhere({
        ...reader,
        [DELEGATED_AUTH]: { human: reader, service: reader },
      }),
    ).toBeUndefined();
  });

  it("refuse un périmètre dont l'organisation n'est pas chargée", () => {
    expect(() =>
      applicationScopeWhere({ ...admin, scopeOrganization: null }),
    ).toThrow(ForbiddenException);
  });

  it("conserve le périmètre effectif lorsque le rôle est plafonné", () => {
    const restricted = {
      ...reader,
      scopeOrganization: { ...reader.scopeOrganization, path: "/SG/Service" },
    };
    const expected = organizationApplicationsWhere("/SG/Service");
    expect(
      applicationScopeWhere({
        ...restricted,
        [IMPERSONATION_AUTH]: { admin, target: reader },
      }),
    ).toEqual(expected);
    for (const principals of [
      { human: admin, service: reader },
      { human: reader, service: admin },
    ]) {
      expect(
        applicationScopeWhere({ ...restricted, [DELEGATED_AUTH]: principals }),
      ).toEqual(expected);
    }
  });
});
