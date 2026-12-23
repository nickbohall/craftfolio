import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { PhotoGrid, newPhoto, type GridPhoto } from '../../components/project/PhotoGrid';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { Button, NavAction, NavBar } from '../../components/ui';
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

  const next = () => navigation.navigate('AddDetails', { photos: photos.map((p) => p.uri) });
  return (
    <View style={styles.container}>
      <NavBar
        title="New project"
        left={<NavAction label="Cancel" onPress={() => navigation.goBack()} />}
        right={photos.length > 0 && <NavAction label="Next" strong onPress={next} />}
      />
      <PhotoGrid
        photos={photos} onChange={setPhotos} onAdd={(uris) => setPhotos((prev) => [...prev, ...uris.map(newPhoto)])}
        emptyAction={<Button label="No photos yet" kind="link" onPress={next} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
});
