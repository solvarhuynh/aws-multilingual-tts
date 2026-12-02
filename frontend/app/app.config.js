module.exports = ({ config }) => process.env.TTS_EMBEDDED_WEB === '1'
  ? { ...config, experiments: { ...config.experiments, baseUrl: '/mobile' } }
  : config;
