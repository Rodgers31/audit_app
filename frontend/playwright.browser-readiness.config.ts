import original from './playwright.ci-cohorts.config';

const servers = original.webServer;
if (!Array.isArray(servers)) throw new Error('Browser readiness requires the fixture API and frontend');

export default {
  ...original,
  webServer: servers.map((server, index) => index === 0
    ? { ...server, env: { ...server.env, BROWSER_READINESS_DEBT_HEADLINE: '1' } }
    : server),
  testDir: './browser-regressions',
  outputDir: './readiness-results',
  reporter: [['list'], ['html', { outputFolder: './readiness-report', open: 'never' }],
    ['json', { outputFile: './readiness-results/results.json' }]],
};
