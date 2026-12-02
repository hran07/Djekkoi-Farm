import { AndroidConfig, withAndroidManifest } from "expo/config-plugins";

const withMapsApiKey = (config) =>
  withAndroidManifest(config, (c) => {
    const key = process.env.GOOGLE_MAPS_API_KEY;
    if (!key) throw new Error("GOOGLE_MAPS_API_KEY kosong saat prebuild");
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(
      app,
      "com.google.android.geo.API_KEY",
      key,
    );
    return c;
  });

export default ({ config }) =>
  withMapsApiKey({
    ...config,
    android: {
      ...config.android,
      googleServicesFile:
        process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json",
    },
  });
