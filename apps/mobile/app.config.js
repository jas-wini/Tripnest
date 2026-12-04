module.exports = ({ config }) => {
  const host = process.env.TRIPNEST_ANDROID_APP_LINK_HOST?.trim().toLowerCase();
  const project = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  if (host && !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host)) {
    throw new Error("TRIPNEST_ANDROID_APP_LINK_HOST must be a hostname without a scheme, port, or path.");
  }

  const intentFilters = [...(config.android?.intentFilters ?? [])];
  function addAppLink(hostname, pathPrefix) {
    intentFilters.push({
      action: "VIEW",
      autoVerify: true,
      data: [{ scheme: "https", host: hostname, pathPrefix }],
      category: ["BROWSABLE", "DEFAULT"],
    });
  }

  if (host) addAppLink(host, "/join/");
  if (project) addAppLink(`${project}.firebaseapp.com`, "/__/auth/links");
  return { ...config, android: { ...config.android, intentFilters } };
};
