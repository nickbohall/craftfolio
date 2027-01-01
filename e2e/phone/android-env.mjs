// Where the Android tools live on this PC. Everything is on G:, nothing under AppData.
import { delimiter, join } from 'node:path';

const tools = process.env.ANDROID_TOOLS ?? 'G:\\programming\\tools';
const sdk = join(tools, 'android-sdk');
const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';

export const androidEnv = {
  ...process.env,
  JAVA_HOME: join(tools, 'jdk17'),
  ANDROID_HOME: sdk,
  ANDROID_USER_HOME: join(tools, 'android-home'),
  ANDROID_AVD_HOME: join(tools, 'android-home', 'avd'),
  GRADLE_USER_HOME: join(tools, 'gradle-home'),
  TEMP: join(tools, 'tmp'), TMP: join(tools, 'tmp'), // Java can't open its sockets in the virtualized AppData temp folder
  MAESTRO_CLI_NO_ANALYTICS: '1',
  [pathKey]: [
    join(tools, 'jdk17', 'bin'), join(sdk, 'platform-tools'), join(sdk, 'emulator'),
    join(tools, 'maestro', 'bin'), process.env[pathKey],
  ].join(delimiter),
};
