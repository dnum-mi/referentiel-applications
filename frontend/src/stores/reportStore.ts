import { isApiSuccess } from "@/api/api-result";
import type { CreateReportRequestDto, ReportStatus } from "@/client/types.gen";
import { defineStore } from "pinia";
import api from "@/api/index";

export const useReportStore = defineStore("reportStore", () => {
  const proposeGlobalReport = async (description: string) => {
    const payload = {
      description,
    };

    try {
      const response = await api.reportsControllerCreate({ body: payload });
      if (!isApiSuccess(response)) {
        throw new Error("Erreur lors de la création du signalement");
      }
      if (!response.data) {
        console.warn("Aucune donnée retournée lors de la création du signalement.");
      }
    } catch (err) {
      console.error("❌ Erreur lors de la création du signalement :", err);
      throw err;
    }
  };

  const proposeReport = async (applicationId: string, description: string) => {
    const payload: CreateReportRequestDto = {
      applicationId,
      description,
    };

    try {
      const response = await api.applicationReportsControllerCreate({ path: { applicationId }, body: payload });
      if (!isApiSuccess(response)) {
        throw new Error("Erreur lors de la création du signalement");
      }
      if (!response.data) {
        console.warn("Aucune donnée retournée lors de la création du signalement.");
      }
    } catch (err) {
      console.error("❌ Erreur lors de la création du signalement :", err);
      throw err;
    }
  };

  const updateReport = async (id: string, applicationId: string, status: ReportStatus, notify: boolean = false) => {
    try {
      const request = applicationId
        ? api.applicationReportsControllerUpdate({ path: { applicationId, id }, body: { status }, query: { notify } })
        : api.reportsControllerUpdate({ path: { id }, body: { status }, query: { notify } });
      const response = await request;
      if (!isApiSuccess(response)) throw new Error("Erreur lors de la mise à jour du statut du signalement.");
      return true;
    } catch (error) {
      console.error("Erreur lors de l'enregistrement des modifications : ", error);
      // Relancée : les appelants (ex. ReportStatusTag) comptent sur ce rejet pour revenir sur
      // l'état affiché et signaler l'échec, au lieu de laisser croire que tout s'est bien passé.
      throw error;
    }
  };

  const updateNotes = async (id: string, notes: string = "", notify: boolean = false, applicationId?: string) => {
    try {
      const response = applicationId
        ? await api.applicationReportsControllerUpdate({ path: { applicationId, id }, body: { notes }, query: { notify } })
        : await api.reportsControllerUpdate({ path: { id }, body: { notes }, query: { notify } });
      if (!isApiSuccess(response)) throw new Error("Erreur lors de l'enregistrement de la note.");
      return true;
    } catch (error) {
      console.error("Erreur lors de l'enregistrement des modifications : ", error);
      throw error;
    }
  };

  return {
    proposeReport,
    proposeGlobalReport,
    updateReport,
    updateNotes,
  };
});
