module.exports = ({ config }) => {
  const host = process.env.TRIPNEST_ANDROID_APP_LINK_HOST?.trim().toLowerCase();
  if (!host) return config;
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host)) {
    throw new Error("TRIPNEST_ANDROID_APP_LINK_HOST must be a hostname without a scheme, port, or path.");
  }
  return {
    ...config,
    android: {
      ...config.android,
      intentFilters: [
        ...(config.android?.intentFilters ?? []),
        {
          action: "VIEW",
          autoVerify: true,
          data: [{ scheme: "https", host, pathPrefix: "/join/" }],
          category: ["BROWSABLE", "DEFAULT"],
        },
      ],
    },
  };
};
