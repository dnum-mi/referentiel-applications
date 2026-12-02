import type { BaseService } from "src/common/base.service";
import type { HostingOptionService } from "src/hosting-option/hosting-option.service";
import type { LabelsService } from "src/labels/labels.service";
import type { PrismaService } from "src/prisma/prisma.service";
import type { Tag } from "src/tag/entities/tag.entity";
import type { TagsService } from "src/tag/tags.service";
import type { TechnicalDebtInfoService } from "src/technical-debt-info/technical-debt-info.service";

// Ces contrats sont vérifiés par tsc. Un élargissement à des arguments non
// typés rend les @ts-expect-error inutilisés et fait échouer la compilation.
type Accepts<Expected, Actual extends Expected> = Actual;
type KeysOfUnion<T> = T extends unknown ? keyof T : never;
type NoFields = Record<never, never>;
type TagDelegate = ConstructorParameters<
  typeof BaseService<Tag, PrismaService["tag"]>
>[0];
type TagCreate = Parameters<TagsService["create"]>;
type TagUpdate = Parameters<TagsService["update"]>;
type TagFind = Parameters<TagsService["findOne"]>;
type TagList = Parameters<TagsService["findAll"]>;
type TagDelete = Parameters<TagsService["delete"]>;
type LabelCreate = Parameters<LabelsService["create"]>;
type LabelByName = {
  value: string;
  application: { connect: { name: string } };
};
type HostingCreate = Parameters<HostingOptionService["create"]>;
type DebtCreate = Parameters<TechnicalDebtInfoService["create"]>;

export type BaseServiceContracts = [
  Accepts<TagDelegate, PrismaService["tag"]>,
  // @ts-expect-error Le délégué doit correspondre au modèle.
  Accepts<TagDelegate, PrismaService["label"]>,
  Accepts<TagCreate, [{ name: string }]>,
  Accepts<TagUpdate, [string, { name: { set: string } }]>,
  Accepts<TagFind, [string, { applications: { select: { id: true } } }]>,
  Accepts<TagList, [{ where: { name: { contains: string } }; pageSize: 10 }]>,
  Accepts<TagDelete, [string, { include: { applications: true } }]>,
  // @ts-expect-error Le nom est obligatoire.
  Accepts<TagCreate, [NoFields]>,
  // @ts-expect-error Le nom reste textuel.
  Accepts<TagUpdate, [string, { name: number }]>,
  // @ts-expect-error value appartient aux labels.
  Accepts<KeysOfUnion<TagUpdate[1]>, "value">,
  // @ts-expect-error Les filtres sont spécifiques au modèle.
  Accepts<TagList, [{ where: { value: string } }]>,
  // @ts-expect-error La relation labelSource est inconnue pour un tag.
  Accepts<TagFind, [string, { labelSource: true }]>,
  // @ts-expect-error Les champs d'un select imbriqué restent contrôlés.
  Accepts<TagFind, [string, { applications: { select: { unknown: true } } }]>,
  // @ts-expect-error Les includes de création restent spécifiques au modèle.
  Accepts<TagCreate, [{ name: string }, { include: { labelSource: true } }]>,
  // @ts-expect-error Les includes de mise à jour restent spécifiques au modèle.
  Accepts<TagUpdate, [string, NoFields, { include: { labelSource: true } }]>,
  // @ts-expect-error Les includes de suppression restent spécifiques au modèle.
  Accepts<TagDelete, [string, { include: { labelSource: true } }]>,
  Accepts<LabelCreate, [{ value: string; applicationId: string }]>,
  Accepts<
    LabelCreate,
    [{ value: string; application: { connect: { id: string } } }]
  >,
  // @ts-expect-error Le lien à une application reste obligatoire.
  Accepts<LabelCreate, [{ value: string }]>,
  // @ts-expect-error Une relation imbriquée refuse les champs inconnus.
  Accepts<LabelCreate, [LabelByName]>,
  Accepts<
    HostingCreate,
    [{ provider: string; platform: string; site: string }]
  >,
  // @ts-expect-error Le site seul est insuffisant.
  Accepts<HostingCreate, [{ site: string }]>,
  Accepts<DebtCreate, [{ applicationId: string; technicalMaturity: 3 }]>,
  // @ts-expect-error Le service de dette technique conserve le typage de create.
  Accepts<DebtCreate, [{ unknown: true }]>,
];
