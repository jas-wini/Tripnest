module.exports = ({ config }) => {
  const host = process.env.TRIPNEST_ANDROID_APP_LINK_HOST?.trim().toLowerCase();
  const iosHost = process.env.TRIPNEST_IOS_UNIVERSAL_LINK_HOST?.trim().toLowerCase();
  const project = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  const hostnamePattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  for (const [name, hostname] of Object.entries({
    TRIPNEST_ANDROID_APP_LINK_HOST: host,
    TRIPNEST_IOS_UNIVERSAL_LINK_HOST: iosHost,
  })) {
    if (hostname && !hostnamePattern.test(hostname)) {
      throw new Error(`${name} must be a hostname without a scheme, port, or path.`);
    }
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
  const googleIosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  if (googleIosClientId && !/^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/.test(googleIosClientId)) {
    throw new Error("EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID must be an iOS OAuth client ID.");
  }
  const associatedDomains = [
    ...(config.ios?.associatedDomains ?? []),
    ...(iosHost ? [`applinks:${iosHost}`] : []),
    ...(project ? [`applinks:${project}.firebaseapp.com`] : []),
  ];
  const plugins = config.plugins?.map(plugin => plugin === "@react-native-google-signin/google-signin" && googleIosClientId
    ? [plugin, { iosUrlScheme: googleIosClientId.split(".").reverse().join(".") }]
    : plugin);
  return {
    ...config,
    plugins,
    android: { ...config.android, intentFilters },
    ios: { ...config.ios, associatedDomains: [...new Set(associatedDomains)] },
  };
};
