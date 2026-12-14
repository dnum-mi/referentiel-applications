import type { PrismaService } from "../prisma/prisma.service";
import { EmailLogService } from "./email-log.service";

it.each([true, false])(
  "enregistre le contenu et l’état d’envoi du courriel (%s)",
  async (wasSent) => {
    const data = {
      to: "destinataire@example.org",
      subject: "Bilan",
      text: "Message",
      html: "<p>Message</p>",
      wasSent,
    };
    const row = { ...data, id: "id", sentAt: new Date() };
    const create = jest.fn().mockResolvedValue(row);
    const service = new EmailLogService({
      emailLog: { create },
    } as unknown as PrismaService);
    await expect(service.log(data)).resolves.toEqual(row);
    expect(create).toHaveBeenCalledWith({ data });
  },
);
