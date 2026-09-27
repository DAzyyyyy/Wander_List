import * as Notifications from 'expo-notifications';
import { type Href, useRouter } from 'expo-router';
import { useEffect } from 'react';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function getExpenseUrl(
  response: Notifications.NotificationResponse,
): Href | null {
  const url =
    response.notification.request.content.data?.url;

  if (
    typeof url !== 'string' ||
    !url.startsWith('/trips/')
  ) {
    return null;
  }

  return url as Href;
}

export function useExpenseNotificationNavigation() {
  const router = useRouter();

  useEffect(() => {
    function openNotification(
      response: Notifications.NotificationResponse,
    ) {
      const url = getExpenseUrl(response);

      if (url) {
        router.push(url);
      }
    }

    const subscription =
      Notifications.addNotificationResponseReceivedListener(
        openNotification,
      );

    let active = true;

    Notifications.getLastNotificationResponseAsync()
      .then(async (response) => {
        if (active && response) {
          openNotification(response);
          await Notifications.clearLastNotificationResponseAsync();
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
      subscription.remove();
    };
  }, [router]);
}
