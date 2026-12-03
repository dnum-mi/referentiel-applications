import type { TestingModule } from "@nestjs/testing";
import { Test } from "@nestjs/testing";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";

describe("appController", () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe("root", () => {
    it('should return "Bienvenue sur le Référentiel des applications."', () => {
      expect(appController.getHello()).toBe(
        "Bienvenue sur le Référentiel des applications.",
      );
    });
  });
});
