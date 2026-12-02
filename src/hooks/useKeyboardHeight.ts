import { useEffect, useState } from 'react';
import { Dimensions, Keyboard, KeyboardEvent, Platform } from 'react-native';

/**
 * Mengembalikan tinggi keyboard saat ini dalam pixel (0 saat keyboard tersembunyi).
 */
export function useKeyboardHeight(): number {
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS === 'ios') {
      const onChangeFrame = (e: KeyboardEvent) => {
        const screenHeight = Dimensions.get('window').height;
        const height = e.endCoordinates
          ? Math.max(0, screenHeight - e.endCoordinates.screenY)
          : 0;
        setKeyboardHeight(height > 0 ? height : e.endCoordinates?.height || 0);
      };
      const onHide = () => setKeyboardHeight(0);

      const subChange = Keyboard.addListener('keyboardWillChangeFrame', onChangeFrame);
      const subHide = Keyboard.addListener('keyboardWillHide', onHide);
      return () => {
        subChange.remove();
        subHide.remove();
      };
    }

    const onShow = (e: KeyboardEvent) => {
      setKeyboardHeight(e.endCoordinates?.height || 0);
    };
    const onHide = () => setKeyboardHeight(0);

    const subShow = Keyboard.addListener('keyboardDidShow', onShow);
    const subHide = Keyboard.addListener('keyboardDidHide', onHide);
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, []);

  return keyboardHeight;
}
