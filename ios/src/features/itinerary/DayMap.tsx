// 单日地图（Task 3.6）：react-native-maps，iOS 默认 Apple Maps（Expo Go 里可直接用）。
// web 端见 DayMap.web.tsx（react-native-maps 不支持 web）。
import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { colors, space, typography } from '@/core/design-system';
import type { LatLng, MapStop } from './geo';
import { Text } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';

export type DayMapProps = {
  stops: MapStop[];
  base: LatLng | null; // 住宿，路线起点
  baseName?: string | null;
  route: LatLng[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

const EDGE = { top: 80, right: 60, bottom: 220, left: 60 };

export function DayMap({ stops, base, baseName, route, selectedId, onSelect }: DayMapProps) {
  const { t } = useI18n();
  const mapRef = useRef<MapView>(null);
  const ready = useRef(false);

  const fit = useCallback(() => {
    if (!ready.current || route.length === 0) return;
    mapRef.current?.fitToCoordinates(route, { edgePadding: EDGE, animated: true });
  }, [route]);

  // 换天 / 路线变了：重新框住整条路线
  useEffect(fit, [fit]);

  // 选中某一站（点 marker 或滑卡片）：把地图移过去
  useEffect(() => {
    const stop = stops.find((s) => s.id === selectedId);
    if (stop && ready.current) mapRef.current?.animateCamera({ center: stop.coord });
  }, [selectedId, stops]);

  return (
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      onMapReady={() => {
        ready.current = true;
        fit();
      }}
      pitchEnabled={false}
      rotateEnabled={false}
      toolbarEnabled={false}
    >
      {route.length > 1 ? <Polyline coordinates={route} strokeColor={colors.primary} strokeWidth={4} lineDashPattern={[1]} /> : null}

      {base ? (
        <Marker coordinate={base} title={baseName ?? t('住宿')} anchor={{ x: 0.5, y: 0.5 }}>
          <View style={styles.base}>
            <Ionicons name="bed" size={16} color={colors.white} />
          </View>
        </Marker>
      ) : null}

      {stops.map((s) => {
        const selected = s.id === selectedId;
        return (
          <Marker
            key={s.id}
            coordinate={s.coord}
            onPress={() => onSelect(s.id)}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={selected ? 10 : 1}
          >
            <View style={[styles.pin, selected && styles.pinSelected]}>
              <Text style={[styles.pinText, selected && styles.pinTextSelected]}>{s.order}</Text>
            </View>
          </Marker>
        );
      })}
    </MapView>
  );
}

const styles = StyleSheet.create({
  pin: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.primary,
  },
  pinSelected: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primary },
  pinText: { ...typography.caption, fontWeight: '700', color: colors.primary },
  pinTextSelected: { color: colors.white, fontSize: 15 },
  base: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.success,
    borderWidth: 2,
    borderColor: colors.white,
    padding: space.xs / 4,
  },
});
