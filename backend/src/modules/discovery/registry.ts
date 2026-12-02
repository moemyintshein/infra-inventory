import type { IntegrationType } from "@prisma/client";
import { UnprocessableError } from "../../lib/errors";
import { ansibleProvider } from "./providers/ansible";
import { deviceImportProvider } from "./providers/device-import";
import { powerProtectProvider, powerStoreProvider, unityProvider } from "./providers/storage";
import { networkProvider } from "./providers/network";
import { vmwareProvider } from "./providers/vmware";
import { kubernetes } from "./providers/kubernetes";
import type { DiscoveryProvider } from "./types";

const providers = new Map<IntegrationType, DiscoveryProvider>();

export function registerProvider(provider: DiscoveryProvider): void {
  providers.set(provider.type, provider);
}

export function getProvider(type: IntegrationType): DiscoveryProvider {
  const provider = providers.get(type);
  if (!provider) {
    throw new UnprocessableError(
      `Discovery execution for "${type}" integrations is not available in this build. Configure a supported provider or use CSV/XLSX import.`,
    );
  }
  return provider;
}

export function hasProvider(type: IntegrationType): boolean {
  return providers.has(type);
}

export function providerTypes(): IntegrationType[] {
  return [...providers.keys()];
}

registerProvider(deviceImportProvider);
registerProvider(ansibleProvider);
registerProvider(vmwareProvider);
registerProvider(powerStoreProvider);
registerProvider(unityProvider);
registerProvider(powerProtectProvider);
registerProvider(networkProvider);
registerProvider(kubernetes);
