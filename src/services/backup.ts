import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { exportAllDataJson } from '@/db/database';

export async function shareDataBackup(): Promise<void> {
  const jsonContent = await exportAllDataJson();
  const fileName = `bloodcare_backup_${new Date().toISOString().slice(0, 10)}.json`;

  if (Platform.OS === 'web') {
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
    return;
  }

  const file = new File(Paths.cache, fileName);
  if (!file.exists) {
    file.create();
  }
  await file.write(jsonContent);

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('当前设备不支持文件分享功能');
  }

  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: '导出血康助手数据备份',
    UTI: 'public.json',
  });
}
