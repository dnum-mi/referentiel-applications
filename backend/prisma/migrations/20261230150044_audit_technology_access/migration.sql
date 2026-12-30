-- AlterTable
ALTER TABLE "ActionLog" ADD COLUMN     "accessPermission" "Permission",
ADD COLUMN     "accessRole" "Roles",
ADD COLUMN     "accessScope" TEXT;
