import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { PhotoGrid, newPhotoKey, type GridPhoto } from '../../components/project/PhotoGrid';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { NavAction, NavBar } from '../../components/ui';
import { Colors } from '../../constants/colors';

type RootStackParamList = {
  AddPhotos: undefined;
  AddDetails: { photos: string[] };
};
type Props = NativeStackScreenProps<RootStackParamList, 'AddPhotos'>;

export default function AddPhotosScreen({ navigation }: Props) {
  const [photos, setPhotos] = useState<GridPhoto[]>([]);
  // Only while in front: once the details screen has saved the project, this one is removed from behind it.
  useUnsavedChanges(useIsFocused() && photos.length > 0);

  return (
    <View style={styles.container}>
      <NavBar
        title="Add photos"
        left={<NavAction label="Cancel" onPress={() => navigation.goBack()} />}
        right={<NavAction label={photos.length ? 'Next' : 'Skip'} strong onPress={() => navigation.navigate('AddDetails', { photos: photos.map((p) => p.uri) })} />}
      />
      <PhotoGrid photos={photos} onChange={setPhotos} onAdd={(uris) => setPhotos((prev) => [...prev, ...uris.map((uri) => ({ key: newPhotoKey(), uri }))])} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
});
