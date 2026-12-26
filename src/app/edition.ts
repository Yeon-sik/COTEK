// Vite derives this from the native bundle ID. Never switch profiles in storage.
export const isPersonal = import.meta.env.COTEK_PUBLIC !== true;
export const somaLocalEnabled = import.meta.env.COTEK_SOMA_LOCAL === true;
export const somaCloudEnabled = import.meta.env.COTEK_SOMA_CLOUD === true;
export const editionName = isPersonal ? "COTEK 개인용" : "COTEK Public";
