import React, { useState } from 'react';
import { Keyboard, Platform, StyleSheet, Text, useWindowDimensions } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Colors } from '../../constants/colors';
import { Space, Typography } from '../../constants/typography';
import { fromDateString, toDateString } from '../../lib/forms';
import { Button, PickerField, Sheet } from '../ui';

const show = (value: string) => fromDateString(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** Picks a day up to today, held as YYYY-MM-DD. Opens on today when nothing is set, so Done alone picks today. */
export function DayPicker({ open, title, value, onPick, onClose }: {
  open: boolean; title: string; value: string | null; onPick: (value: string) => void; onClose: () => void;
}) {
  const today = toDateString(new Date());
  const { height } = useWindowDimensions();
  const [draft, setDraft] = useState<string | null>(null);
  const day = draft ?? value ?? today;
  const latest = value && value > today ? value : today;

  function finish(picked: string | null) {
    setDraft(null);
    onClose();
    if (picked) onPick(picked);
  }

  const picker = (
    <DateTimePicker
      value={fromDateString(day)} maximumDate={fromDateString(latest)} mode="date"
      {...(Platform.OS === 'ios' && { display: 'spinner', themeVariant: 'light', style: styles.wheel })}
      onChange={(event, date) => {
        const picked = event.type === 'set' && date ? toDateString(date) : null;
        if (Platform.OS !== 'ios') finish(picked);
        else if (picked) setDraft(picked);
      }}
    />
  );
  if (Platform.OS !== 'ios') return open ? picker : null;
  return (
    <Sheet visible={open} title={title} onClose={() => finish(null)} scroll={height < 480}>
      {picker}
      <Button label="Done" onPress={() => finish(day)} style={styles.done} />
    </Sheet>
  );
}

/** An optional day. */
export function DateField({ label, value, onChange, error }: { label: string; value: string | null; onChange: (value: string | null) => void; error?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PickerField
        label={label} value={value && show(value)} placeholder="Pick a day" onPress={() => { Keyboard.dismiss(); setOpen(true); }} onClear={() => onChange(null)}
        containerStyle={error ? styles.withError : undefined}
      />
      {!!error && <Text style={styles.error}>{error}</Text>}
      <DayPicker open={open} title={label} value={value} onPick={onChange} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  wheel: { alignSelf: 'stretch' },
  done: { marginTop: Space.md },
  withError: { marginBottom: 5 },
  error: { ...Typography.small, color: Colors.error, marginBottom: Space.lg },
});
