import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { OptionRow, PickerField, Sheet } from '../ui';

/** A field that opens a sheet of choices. */
export function ChoiceField<T extends string>({ label, value, options, onChange, onClear, placeholder = 'Choose', containerStyle }: {
  label: string; value: T | null; options: { value: T; label: string }[]; onChange: (value: T) => void; onClear?: () => void;
  placeholder?: string; containerStyle?: StyleProp<ViewStyle>;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <PickerField
        label={label} value={options.find((o) => o.value === value)?.label ?? value} placeholder={placeholder} onPress={() => setOpen(true)} onClear={onClear}
        containerStyle={containerStyle}
      />
      <Sheet visible={open} title={label} onClose={() => setOpen(false)}>
        {options.map((o) => (
          <OptionRow key={o.value} label={o.label} selected={o.value === value} onPress={() => { onChange(o.value); setOpen(false); }} />
        ))}
      </Sheet>
    </>
  );
}
