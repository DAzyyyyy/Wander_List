import React, { forwardRef, type ComponentProps, type ComponentRef, type ReactNode } from 'react';
import {
  Alert as NativeAlert,
  Text as NativeText,
  TextInput as NativeTextInput,
  type AlertButton,
  type AlertOptions,
} from 'react-native';
import { useI18n } from './index';
import { currentLanguage } from './runtime';
import { translateText } from './translate';

function translateNode(node: ReactNode, language: 'zh' | 'en'): ReactNode {
  if (typeof node === 'string') return translateText(node, language);
  if (Array.isArray(node)) return node.map((child, index) => (
    <React.Fragment key={index}>{translateNode(child, language)}</React.Fragment>
  ));
  return node;
}

export const Text = forwardRef<ComponentRef<typeof NativeText>, ComponentProps<typeof NativeText>>(
  function TranslatedText({ children, ...props }, ref) {
    const { language } = useI18n();
    return <NativeText ref={ref} {...props}>{translateNode(children, language)}</NativeText>;
  },
);

export const TextInput = forwardRef<ComponentRef<typeof NativeTextInput>, ComponentProps<typeof NativeTextInput>>(
  function TranslatedTextInput({ placeholder, ...props }, ref) {
    const { language } = useI18n();
    return <NativeTextInput ref={ref} placeholder={placeholder ? translateText(placeholder, language) : placeholder} {...props} />;
  },
);

export const Alert = {
  alert(
    title: string,
    message?: string,
    buttons?: AlertButton[],
    options?: AlertOptions,
  ) {
    const language = currentLanguage();
    NativeAlert.alert(
      translateText(title, language),
      message ? translateText(message, language) : message,
      buttons?.map((button) => ({
        ...button,
        text: button.text ? translateText(button.text, language) : button.text,
      })),
      options,
    );
  },
};
