import { describe, it, expect, vi, beforeEach } from "vitest";
import * as settingRepository from "../settingRepository.js";
import * as settingService from "../settingService.js";

vi.mock("../settingRepository.js");

const repo = vi.mocked(settingRepository);

const actor = {
  id: "admin-1",
  name: "Admin User",
  email: "admin@phukettours.com",
  ipAddress: "127.0.0.1",
  userAgent: "vitest",
};

describe("WhatsApp Settings Service", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("normalizes country code and phone number into E.164 digits-only format", () => {
    expect(settingService.normalizeWhatsAppNumber("+66", "081-234-5678")).toBe("66812345678");
    expect(settingService.normalizeWhatsAppNumber("66", "81 234 5678")).toBe("66812345678");
    expect(settingService.normalizeWhatsAppNumber("66", "66812345678")).toBe("66812345678");
    expect(settingService.normalizeWhatsAppNumber("66", "")).toBe("");
  });

  it("returns default settings when nothing is stored", async () => {
    repo.getSettingByKey.mockResolvedValue(null);
    const config = await settingService.getWhatsAppSettings();
    expect(config.countryCode).toBe("66");
    expect(config.floatingButtonEnabled).toBe(false);
    expect(config.tourEnquiryTemplate).toContain("{{tourName}}");
    expect(config.bookingConfirmationTemplate).toContain("{{bookingReference}}");
  });

  it("exposes only public configuration fields in getPublicWhatsAppSettings", async () => {
    repo.getSettingByKey.mockResolvedValue({
      value: JSON.stringify({
        countryCode: "66",
        phoneNumber: "812345678",
        businessNumber: "66812345678",
        floatingButtonEnabled: true,
        tourEnquiryEnabled: true,
        bookingConfirmationEnabled: false,
        defaultWelcomeMessage: "Hello!",
        tourEnquiryTemplate: "Hi {{tourName}}",
        bookingConfirmationTemplate: "Ref {{bookingReference}}",
      }),
    } as any);

    const pub = await settingService.getPublicWhatsAppSettings();
    expect(pub).toEqual({
      businessNumber: "66812345678",
      floatingButtonEnabled: true,
      tourEnquiryEnabled: true,
      bookingConfirmationEnabled: false,
      defaultWelcomeMessage: "Hello!",
      tourEnquiryTemplate: "Hi {{tourName}}",
      bookingConfirmationTemplate: "Ref {{bookingReference}}",
    });
    expect("countryCode" in pub).toBe(false);
    expect("phoneNumber" in pub).toBe(false);
  });

  it("rejects invalid phone number length", async () => {
    repo.getSettingByKey.mockResolvedValue(null);
    await expect(
      settingService.updateWhatsAppSettings(
        { countryCode: "66", phoneNumber: "123", floatingButtonEnabled: true },
        actor
      )
    ).rejects.toThrow(/Invalid WhatsApp business number/i);
  });

  it("requires a valid business number when enabling any feature", async () => {
    repo.getSettingByKey.mockResolvedValue(null);
    await expect(
      settingService.updateWhatsAppSettings(
        { countryCode: "66", phoneNumber: "", floatingButtonEnabled: true },
        actor
      )
    ).rejects.toThrow(/valid WhatsApp business number is required/i);
  });

  it("persists normalized settings and writes an audit log on valid update", async () => {
    repo.getSettingByKey.mockResolvedValue(null);
    repo.setPlaintextSetting.mockResolvedValue({} as any);
    repo.logSettingAudit.mockResolvedValue({} as any);

    const updated = await settingService.updateWhatsAppSettings(
      {
        countryCode: "+66",
        phoneNumber: "081 234 5678",
        floatingButtonEnabled: true,
        tourEnquiryEnabled: true,
        bookingConfirmationEnabled: true,
        defaultWelcomeMessage: "Welcome to PhuketTours!",
      },
      actor
    );

    expect(updated.businessNumber).toBe("66812345678");
    expect(updated.floatingButtonEnabled).toBe(true);
    expect(repo.setPlaintextSetting).toHaveBeenCalledWith(
      "WHATSAPP",
      "whatsapp.config",
      expect.stringContaining("66812345678"),
      "admin-1",
      expect.any(String)
    );
    expect(repo.logSettingAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        category: "WHATSAPP",
        action: "UPDATE_WHATSAPP_SETTINGS",
        actorId: "admin-1",
      })
    );
  });
});
