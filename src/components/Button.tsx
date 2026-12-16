import React from 'react';
import {
  ActivityIndicator,
  TouchableOpacity,
  Text,
  StyleSheet,
  StyleProp,
  ViewStyle,
  TextStyle,
} from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { FontNames } from '@/constants/theme';

export type ButtonVariant = 'default' | 'pri' | 'red' | 'ghost';
export type ButtonSize = 'md' | 'sm';

interface ButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  wide?: boolean;
  disabled?: boolean;
  loading?: boolean;
  onPress: () => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
}

function extractPlainText(node: React.ReactNode): string | null {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (node === null || node === undefined || typeof node === 'boolean') {
    return '';
  }
  if (Array.isArray(node)) {
    const parts: string[] = [];
    for (const item of node) {
      const part = extractPlainText(item);
      if (part === null) return null;
      parts.push(part);
    }
    return parts.join('');
  }
  return null;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'default',
  size = 'md',
  wide = false,
  disabled = false,
  loading = false,
  onPress,
  children,
  style,
  textStyle,
  accessibilityLabel,
}) => {
  const theme = useTheme();

  const getContainerStyle = (): ViewStyle => {
    let bg: string = theme.surface;
    let border: string = theme.line;

    if (variant === 'pri') {
      bg = theme.accent;
      border = theme.accent;
    } else if (variant === 'red') {
      bg = theme.red;
      border = theme.red;
    } else if (variant === 'ghost') {
      bg = 'transparent';
      border = 'transparent';
    }

    const height = size === 'sm' ? 40 : 48;
    const borderRadius = size === 'sm' ? 9 : 12;
    const paddingHorizontal = size === 'sm' ? 12 : 16;

    return {
      backgroundColor: bg,
      borderColor: border,
      borderWidth: variant === 'ghost' ? 0 : 1,
      borderRadius,
      minHeight: height,
      paddingHorizontal,
      paddingVertical: size === 'sm' ? 6 : 10,
      width: wide ? '100%' : undefined,
      alignSelf: wide ? 'stretch' : 'flex-start',
      opacity: disabled ? 0.6 : 1,
    };
  };

  const getTextColor = (): string => {
    if (variant === 'pri') return theme.onAccent;
    if (variant === 'red') return theme.onAccent;
    if (variant === 'ghost') return theme.ink;
    return theme.ink;
  };

  const isDisabled = disabled || loading;
  const plainText = extractPlainText(children);
  const textColor = getTextColor();

  return (
    <TouchableOpacity
      style={[
        styles.btn,
        getContainerStyle(),
        isDisabled && { opacity: 0.6 },
        style,
      ]}
      onPress={onPress}
      disabled={isDisabled}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      accessibilityRole="button"
      accessibilityLabel={
        accessibilityLabel || (plainText !== null ? plainText : undefined)
      }
    >
      {loading && <ActivityIndicator size="small" color={textColor} />}
      {plainText !== null ? (
        <Text
          style={[
            styles.text,
            {
              color: textColor,
              fontSize: size === 'sm' ? 13.5 : 14.5,
            },
            textStyle,
          ]}
        >
          {plainText}
        </Text>
      ) : (
        children
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  text: {
    flexShrink: 1,
    fontFamily: FontNames.sansBold,
    textAlign: 'center',
  },
});
