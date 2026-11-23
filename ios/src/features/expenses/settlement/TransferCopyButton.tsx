import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Alert } from '@/core/i18n/native';

import { WLButton } from '@/core/design-system';

import {
  createTransferCopyText,
  type TransferCopyInput,
} from './transferCopyData';

export type TransferCopyButtonProps = TransferCopyInput;

export function TransferCopyButton(
  props: TransferCopyButtonProps,
) {
  const [isCopying, setIsCopying] = useState(false);

  async function handlePress() {
    if (isCopying) {
      return;
    }

    setIsCopying(true);

    try {
      const text = createTransferCopyText(props);
      await Clipboard.setStringAsync(text);
      Alert.alert(
        '已复制转账信息',
        '请在常用支付工具中核对收款人与金额后完成转账。',
      );
    } finally {
      setIsCopying(false);
    }
  }

  return (
    <WLButton
      label={isCopying ? '正在复制…' : '复制转账信息'}
      disabled={isCopying}
      onPress={handlePress}
    />
  );
}
