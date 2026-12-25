export interface GeneralSettingsSummary {
  platformName: string;
  supportEmail: string;
  supportPhone: string;
  defaultCurrency: string;
  timezone: string;
  defaultLanguage: string;
  maintenanceMode: boolean;
  isCustomized: boolean;
  updatedAt?: string | null;
}

/**
 * Where the effective payment credentials are sourced from.
 * - "database": stored in the encrypted SystemSetting table.
 * - "environment": provided through process environment variables.
 * - "none": no credential is configured from either source.
 */
export type PaymentCredentialSource = "database" | "environment" | "none";

export interface StripePaymentConfigSummary {
  /**
   * Effective availability. Never true when required credentials are missing.
   * Reflects the DB preference (payment.stripe.enabled) gated by `configured`.
   */
  enabled: boolean;
  environment: "sandbox" | "live";
  publishableKey: string;
  hasSecretKey: boolean;
  maskedSecretKey: string;
  hasWebhookSecret: boolean;
  maskedWebhookSecret: string;
  /** True when the required secret key is available (DB or env). */
  configured: boolean;
  /** Source of the primary (secret key) credential. */
  source: PaymentCredentialSource;
}

export interface PayPalPaymentConfigSummary {
  /**
   * Effective availability. Never true when required credentials are missing.
   * Reflects the DB preference (payment.paypal.enabled) gated by `configured`.
   */
  enabled: boolean;
  environment: "sandbox" | "live";
  clientId: string;
  hasClientSecret: boolean;
  maskedClientSecret: string;
  webhookId: string;
  /** True when both client id and client secret are available (DB or env). */
  configured: boolean;
  /** Source of the primary (client secret) credential. */
  source: PaymentCredentialSource;
}

export interface OmisePaymentConfigSummary {
  /**
   * Effective availability. Never true when required credentials are missing.
   * Reflects the DB preference (payment.omise.enabled) gated by `configured`.
   */
  enabled: boolean;
  environment: "sandbox" | "live";
  publicKey: string;
  hasSecretKey: boolean;
  maskedSecretKey: string;
  hasWebhookSecret: boolean;
  maskedWebhookSecret: string;
  /** True when the required secret key is available (DB or env). */
  configured: boolean;
  /** Source of the primary (secret key) credential. */
  source: PaymentCredentialSource;
}

export interface PaymentGatewaySummary {
  activeProvider: "omise" | "stripe" | "paypal";
  providerName: string;
  enabled: boolean;
  environment: "sandbox" | "live";
  publishableKey: string;
  hasSecretKey: boolean;
  maskedSecretKey: string;
  merchantId: string;
  omise: OmisePaymentConfigSummary;
  stripe: StripePaymentConfigSummary;
  paypal: PayPalPaymentConfigSummary;
  isCustomized: boolean;
  updatedAt?: string | null;
}

export interface WebhookConfigSummary {
  endpointUrl: string;
  hasSigningSecret: boolean;
  maskedSigningSecret: string;
  enabled: boolean;
  lastEventAt: string | null;
  lastEventType: string | null;
  lastVerifiedAt: string | null;
  lastEventStatus: string | null;
  isCustomized: boolean;
  updatedAt?: string | null;
}

export interface CloudinaryConfigSummary {
  cloudName: string;
  apiKey: string;
  hasApiSecret: boolean;
  maskedApiSecret: string;
  folder: string;
  maxFileSizeBytes: number;
  allowedFormats: string[];
  isVerified: boolean;
  connectionStatus: "VERIFIED" | "FAILED" | "NOT_CONFIGURED";
  verifiedAt: string | null;
  isCustomized: boolean;
  updatedAt?: string | null;
}

export interface SmtpConfigSummary {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  hasPass: boolean;
  maskedPass: string;
  fromEmail: string;
  fromName: string;
  enabled: boolean;
  isVerified: boolean;
  connectionStatus: "VERIFIED" | "FAILED" | "NOT_CONFIGURED";
  verifiedAt: string | null;
  isCustomized: boolean;
  updatedAt?: string | null;
}

export interface SystemSettingsOverview {
  general: GeneralSettingsSummary;
  payment: PaymentGatewaySummary;
  webhook: WebhookConfigSummary;
  cloudinary: CloudinaryConfigSummary;
  smtp: SmtpConfigSummary;
  serverTime: string;
}

export interface UpdateGeneralSettingsInput {
  platformName?: string;
  supportEmail?: string;
  supportPhone?: string;
  timezone?: string;
  defaultLanguage?: string;
  maintenanceMode?: boolean;
}

export interface UpdatePaymentSettingsInput {
  activeProvider?: "omise" | "stripe" | "paypal";
  providerName?: string;
  enabled?: boolean;
  environment?: "sandbox" | "live";
  publishableKey?: string;
  secretKey?: string;
  merchantId?: string;
  confirmLiveMode?: boolean;

  // Provider-specific configs
  omise?: {
    enabled?: boolean;
    environment?: "sandbox" | "live";
    publicKey?: string;
    secretKey?: string;
    webhookSecret?: string;
  };
  stripe?: {
    enabled?: boolean;
    environment?: "sandbox" | "live";
    publishableKey?: string;
    secretKey?: string;
    webhookSecret?: string;
  };
  paypal?: {
    enabled?: boolean;
    environment?: "sandbox" | "live";
    clientId?: string;
    clientSecret?: string;
    webhookId?: string;
  };
}

export interface UpdateWebhookSettingsInput {
  signingSecret?: string;
  enabled?: boolean;
}

export interface UpdateCloudinarySettingsInput {
  cloudName?: string;
  apiKey?: string;
  apiSecret?: string;
  folder?: string;
  maxFileSizeBytes?: number;
  allowedFormats?: string[];
}

export interface UpdateSmtpSettingsInput {
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  fromEmail?: string;
  fromName?: string;
  enabled?: boolean;
}

export interface SendTestEmailInput {
  recipientEmail: string;
}

export interface CryptoAssetConfig {
  symbol: string;
  name: string;
  network: string;
  walletAddress: string;
  qrCodeUrl?: string;
  instructions?: string;
  conversionRule: string;
  enabled: boolean;
}

export interface CheckoutPaymentMethodDetail {
  enabled: boolean;
  paymentLinkUrl?: string;
  accountHolderName?: string;
  supportedCurrency?: string;
  instructions: string;
  emailContent: string;
  accountDetails?: string;
  proofRequired?: boolean;
  referenceRequired?: boolean;
}

export interface CheckoutPaymentMethodsConfig {
  minimumDepositPercentage: number;
  creditCardLinkMode: "AUTOMATIC" | "MANUAL";
  creditCardLink: CheckoutPaymentMethodDetail;
  wise: CheckoutPaymentMethodDetail;
  revolut: CheckoutPaymentMethodDetail;
  crypto: CheckoutPaymentMethodDetail & {
    assets: CryptoAssetConfig[];
    exchangeInstructions: string;
  };
  cashOffice: CheckoutPaymentMethodDetail;
  paypal: CheckoutPaymentMethodDetail;
  bankTransfer: CheckoutPaymentMethodDetail;
  omise: { enabled: boolean; instructions: string };
  stripe: { enabled: boolean; instructions: string };
  updatedAt?: string | null;
}

export type UpdateCheckoutPaymentMethodsInput = Partial<
  Omit<CheckoutPaymentMethodsConfig, "updatedAt">
>;

export interface WhatsAppSettingsConfig {
  countryCode: string;
  phoneNumber: string;
  businessNumber: string;
  floatingButtonEnabled: boolean;
  tourEnquiryEnabled: boolean;
  bookingConfirmationEnabled: boolean;
  defaultWelcomeMessage: string;
  tourEnquiryTemplate: string;
  bookingConfirmationTemplate: string;
}

export interface PublicWhatsAppConfig {
  businessNumber: string;
  floatingButtonEnabled: boolean;
  tourEnquiryEnabled: boolean;
  bookingConfirmationEnabled: boolean;
  defaultWelcomeMessage: string;
  tourEnquiryTemplate: string;
  bookingConfirmationTemplate: string;
}

export interface UpdateWhatsAppSettingsInput {
  countryCode?: string;
  phoneNumber?: string;
  floatingButtonEnabled?: boolean;
  tourEnquiryEnabled?: boolean;
  bookingConfirmationEnabled?: boolean;
  defaultWelcomeMessage?: string;
  tourEnquiryTemplate?: string;
  bookingConfirmationTemplate?: string;
}
