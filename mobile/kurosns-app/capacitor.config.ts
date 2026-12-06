import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cc.cd.kurosns',
  appName: 'KURO SNS',
  webDir: 'www',
  server: {
    // Keep the existing production web app and same-origin API flow intact
    // while the first native test shell is evaluated.
    url: 'https://kurolab.cc.cd/kurosns/',
    cleartext: false,
    allowNavigation: [
      'kurolab.cc.cd',
      'www.kurolab.cc.cd',
      'kurosns.cc.cd',
      'www.kurosns.cc.cd',
      'api.kurosns.cc.cd'
    ]
  },
  android: {
    allowMixedContent: false,
    captureInput: true
  },
  ios: {
    contentInset: 'automatic'
  }
};

export default config;
