import React, { useState } from 'react';
import { Platform, StyleSheet, Text } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Colors } from '../../constants/colors';
import { Space, Typography } from '../../constants/typography';
import { fromDateString, toDateString } from '../../lib/forms';
import { Button, PickerField, Sheet } from '../ui';

const show = (value: string) => fromDateString(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** An optional day, held as YYYY-MM-DD. Opens on today when nothing is set, so Done alone picks today. */
export function DateField({ label, value, onChange, error }: { label: string; value: string | null; onChange: (value: string | null) => void; error?: string }) {
  const today = toDateString(new Date());
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(today);
  const latest = value && value > today ? value : today;

  const picker = (
    <DateTimePicker
      value={fromDateString(draft)} maximumDate={fromDateString(latest)} mode="date"
      {...(Platform.OS === 'ios' && { display: 'spinner', themeVariant: 'light', style: styles.wheel })}
      onChange={(event, date) => {
        const picked = event.type === 'set' && date ? toDateString(date) : null;
        if (Platform.OS === 'ios') {
          if (picked) setDraft(picked);
        } else {
          setOpen(false);
          if (picked) onChange(picked);
        }
      }}
    />
  );

  return (
    <>
      <PickerField
        label={label} value={value && show(value)} placeholder="Pick a day" onPress={() => { setDraft(value ?? today); setOpen(true); }} onClear={() => onChange(null)}
        containerStyle={error ? styles.withError : undefined}
      />
      {!!error && <Text style={styles.error}>{error}</Text>}
      {Platform.OS === 'ios' ? (
        <Sheet visible={open} title={label} onClose={() => setOpen(false)} scroll={false}>
          {picker}
          <Button label="Done" onPress={() => { onChange(draft); setOpen(false); }} style={styles.done} />
        </Sheet>
      ) : open && picker}
    </>
  );
}

const styles = StyleSheet.create({
  wheel: { alignSelf: 'stretch' },
  done: { marginTop: Space.md },
  withError: { marginBottom: 5 },
  error: { ...Typography.small, color: Colors.error, marginBottom: Space.lg },
});
