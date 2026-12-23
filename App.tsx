import React, { useEffect } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { useFonts } from 'expo-font';
import { Fredoka_500Medium } from '@expo-google-fonts/fredoka/500Medium';
import { Fredoka_600SemiBold } from '@expo-google-fonts/fredoka/600SemiBold';
import { Figtree_400Regular } from '@expo-google-fonts/figtree/400Regular';
import { Figtree_500Medium } from '@expo-google-fonts/figtree/500Medium';
import { Figtree_600SemiBold } from '@expo-google-fonts/figtree/600SemiBold';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth, AuthProvider } from './src/hooks/useAuth';
import { supabase } from './src/lib/supabase';
import { PremiumProvider } from './src/hooks/usePremium';
import { track } from './src/lib/analytics';
import { Colors } from './src/constants/colors';
import { Fonts, Typography } from './src/constants/typography';
import SignInScreen from './src/screens/auth/SignInScreen';
import SignUpScreen from './src/screens/auth/SignUpScreen';
import AddPhotosScreen from './src/screens/projects/AddPhotosScreen';
import AddDetailsScreen from './src/screens/projects/AddDetailsScreen';
import AddMaterialScreen from './src/screens/projects/AddMaterialScreen';
import ProjectDetailScreen from './src/screens/projects/ProjectDetailScreen';
import EditProjectScreen from './src/screens/projects/EditProjectScreen';
import EditPhotosScreen from './src/screens/projects/EditPhotosScreen';
import JournalScreen from './src/screens/journal/JournalScreen';
import MaterialsScreen from './src/screens/materials/MaterialsScreen';
import ProfileScreen from './src/screens/profile/ProfileScreen';
import UpgradeScreen from './src/screens/profile/UpgradeScreen';
import WelcomeScreen from './src/screens/onboarding/WelcomeScreen';
import FeaturesScreen from './src/screens/onboarding/FeaturesScreen';
import SetNameScreen from './src/screens/onboarding/SetNameScreen';
import ForgotPasswordScreen from './src/screens/auth/ForgotPasswordScreen';

type RootStackParamList = {
  Tabs: undefined;
  SignIn: undefined;
  SignUp: undefined;
  ForgotPassword: undefined;
  AddPhotos: undefined;
  AddDetails: { photos: string[] };
  AddMaterial: { projectId: string; materialId?: string };
  ProjectDetail: { projectId: string };
  EditProject: { projectId: string };
  EditPhotos: { projectId: string };
  Upgrade: undefined;
  OnboardingWelcome: undefined;
  OnboardingFeatures: undefined;
  OnboardingSetName: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator();

const TAB_ICONS = { Journal: 'images', Stash: 'basket', Profile: 'person' } as const;

function TabNavigator() {
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: Colors.primary,
        tabBarInactiveTintColor: Colors.textTertiary,
        tabBarLabelStyle: { fontFamily: Fonts.bodyBold, fontSize: 12, lineHeight: 16 },
        tabBarIconStyle: { height: 26, flex: 0 },
        tabBarItemStyle: { height: 52, paddingVertical: 2 },
        tabBarStyle: { height: 60 + insets.bottom, paddingTop: 4, paddingBottom: insets.bottom, backgroundColor: Colors.surface, borderTopColor: Colors.border, borderTopWidth: 1 },
        tabBarIcon: ({ focused, color }) => {
          const icon = TAB_ICONS[route.name as keyof typeof TAB_ICONS];
          return <Ionicons name={focused ? icon : `${icon}-outline`} size={24} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Journal" component={JournalScreen} />
      <Tab.Screen name="Stash" component={MaterialsScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

function AppContent() {
  const { session, loading, isNewUser } = useAuth();
  const userId = session?.user.id;
  const [fontsLoaded, fontError] = useFonts({ Fredoka_500Medium, Fredoka_600SemiBold, Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold });

  useEffect(() => {
    if (!loading && userId) track('app_open');
  }, [loading, userId]);

  useEffect(() => {
    const handleDeepLink = async (event: { url: string }) => {
      if (event.url.includes('auth/callback')) {
        await supabase.auth.exchangeCodeForSession(event.url);
      }
    };

    const subscription = Linking.addEventListener('url', handleDeepLink);

    Linking.getInitialURL().then(url => {
      if (url && url.includes('auth/callback')) {
        supabase.auth.exchangeCodeForSession(url);
      }
    });

    return () => subscription.remove();
  }, []);

  // If a font can't load, carry on with the system font.
  if (loading || (!fontsLoaded && !fontError)) {
    return (
      <View style={styles.loading}>
        <Image
          source={require('./assets/images/mascot-neutral.png')}
          style={styles.splashMascot}
          resizeMode="contain"
        />
        <Text style={styles.splashTitle}>Craftfolio</Text>
        <Text style={styles.splashTagline}>Your handmade portfolio.</Text>
        <ActivityIndicator size="small" color={Colors.primary} style={{ marginTop: 24 }} />
      </View>
    );
  }

  return (
    <PremiumProvider>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {!session ? (
            <>
              <Stack.Screen name="SignIn" component={SignInScreen} />
              <Stack.Screen name="SignUp" component={SignUpScreen} />
              <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
            </>
          ) : isNewUser ? (
            <>
              <Stack.Screen name="OnboardingWelcome" component={WelcomeScreen} />
              <Stack.Screen name="OnboardingFeatures" component={FeaturesScreen} />
              <Stack.Screen name="OnboardingSetName" component={SetNameScreen} />
            </>
          ) : (
            <>
              <Stack.Screen name="Tabs" component={TabNavigator} />
              <Stack.Screen name="AddPhotos" component={AddPhotosScreen} />
              <Stack.Screen name="AddDetails" component={AddDetailsScreen} />
              <Stack.Screen name="AddMaterial" component={AddMaterialScreen} />
              <Stack.Screen name="ProjectDetail" component={ProjectDetailScreen} />
              <Stack.Screen name="EditProject" component={EditProjectScreen} />
              <Stack.Screen name="EditPhotos" component={EditPhotosScreen} />
              <Stack.Screen name="Upgrade" component={UpgradeScreen} />
            </>
          )}
        </Stack.Navigator>
      </NavigationContainer>
    </PremiumProvider>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
  splashMascot: {
    width: 180,
    height: 180,
  },
  splashTitle: {
    ...Typography.screenTitle,
    marginTop: 16,
  },
  splashTagline: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: 4,
  },
});
