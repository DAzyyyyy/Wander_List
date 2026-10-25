// 一键修改的翻转动画（Task 3.5）：卡片「是哪个景点」变了就沿 Y 轴翻过去再翻回来，翻到 90° 的瞬间换内容。
// replace 是原地更新（id 不变，换的是 poi_id / 标题），所以用 identity 判断而不是只看 id；
// 只有时间被顺延等不影响景点本身的更新不翻，原地刷新。
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';
import { ItineraryCard, type ItineraryCardProps } from './ItineraryCard';

const OUT_MS = 150;
const IN_MS = 300;

function identity(item: { id: string; poi_id: string | null; title: string }): string {
  return `${item.id}|${item.poi_id ?? ''}|${item.title}`;
}

export function FlipCard(props: ItineraryCardProps) {
  const [shown, setShown] = useState(props);
  const rotate = useRef(new Animated.Value(0)).current;
  const flipping = useRef(false);
  const latest = useRef(props);
  latest.current = props;
  const reduceMotion = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      reduceMotion.current = v;
    });
  }, []);

  useEffect(() => {
    if (identity(props.item) === identity(shown.item) || flipping.current) return;
    if (reduceMotion.current) {
      setShown(latest.current);
      return;
    }
    flipping.current = true;
    Animated.timing(rotate, { toValue: 90, duration: OUT_MS, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => {
      setShown(latest.current); // 此时卡片侧过去看不见，换内容
      rotate.setValue(-90);
      Animated.timing(rotate, { toValue: 0, duration: IN_MS, easing: Easing.out(Easing.back(1.3)), useNativeDriver: true }).start(() => {
        flipping.current = false;
      });
    });
  }, [props, shown.item, rotate]);

  // id 一致时直接用最新 props（时间顺延等原地更新）；翻转过程中显示旧内容的快照
  const display = identity(props.item) === identity(shown.item) ? props : shown;

  return (
    <Animated.View
      style={{
        alignSelf: 'stretch', // 包装层要和原来一样被列表拉满高度，卡片才能撑开
        transform: [{ perspective: 900 }, { rotateY: rotate.interpolate({ inputRange: [-90, 90], outputRange: ['-90deg', '90deg'] }) }],
      }}
    >
      <ItineraryCard {...display} />
    </Animated.View>
  );
}
