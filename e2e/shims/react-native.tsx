// react-native for the test build: react-native-web posing as iOS, with visible alerts and sheets.
// @ts-nocheck
import * as RNW from 'react-native-web';
import { showDialog } from './dialogs';
export * from 'react-native-web';

export const Platform = {
  ...RNW.Platform, OS: 'ios', Version: '18.0', isPad: false,
  select: (o) => ('ios' in o ? o.ios : 'native' in o ? o.native : o.default),
};
export const Alert = {
  alert: (title, message, buttons) => showDialog('alert', title, message, buttons?.length ? buttons : [{ text: 'OK' }]),
};
export const ActionSheetIOS = {
  showActionSheetWithOptions: ({ title, message, options, cancelButtonIndex, destructiveButtonIndex }, cb) =>
    showDialog('sheet', title, message, options.map((text, i) => ({
      text, style: i === cancelButtonIndex ? 'cancel' : i === destructiveButtonIndex ? 'destructive' : 'default', onPress: () => cb(i),
    }))),
};
export const Share = {
  sharedAction: 'sharedAction', dismissedAction: 'dismissedAction',
  share: async (content) => { (window.__shares ??= []).push(content); return { action: 'sharedAction' }; },
};
export const Linking = { ...RNW.Linking, openURL: async (url) => { (window.__openedUrls ??= []).push(url); } };
