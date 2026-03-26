import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.vivekkommareddy.iplauction',
  appName: 'IPL Auction: Multiplayer and Solo vs AI',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'fonts.googleapis.com',
      'fonts.gstatic.com',
      'api.jsonbin.io'
    ]
  },
  ios: {
    contentInset: 'automatic',
    backgroundColor: '#07070f',
    scrollEnabled: false,
    limitsNavigationsToAppBoundDomains: true,
    allowsLinkPreview: false,
    minVersion: '14.0'
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1800,
      launchAutoHide: true,
      backgroundColor: '#07070f',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true
    },
    StatusBar: {
      style: 'dark',
      backgroundColor: '#07070f',
      overlaysWebView: true
    },
    Keyboard: {
      resize: 'body',
      style: 'dark',
      resizeOnFullScreen: true
    }
  }
};

export default config;
