import { logger } from '@/lib/logger';
import { ReactNativeZoomableView } from '@openspacelabs/react-native-zoomable-view';
import Slider from '@react-native-community/slider';
import * as Sharing from 'expo-sharing';
import { useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, TouchableWithoutFeedback, useWindowDimensions, View, StatusBar } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { doodlePathForCommit } from '@/lib/toolkitLogic';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

// Conditional import for Skia to handle Expo Go limitations
let Canvas: any = null;
let Path: any = null;

try {
  const Skia = require('@shopify/react-native-skia');
  Canvas = Skia.Canvas;
  Path = Skia.Path;
} catch (error) {
  logger.warn('Skia not available in this environment:', error instanceof Error ? error.message : String(error));
}


export default function EnhancedDoodle() {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const [isSaving, setIsSaving] = useState(false);

  const [paths, setPaths] = useState<{ d: string; color: string; strokeWidth: number }[]>([]);
  const [redoStack, setRedoStack] = useState<{ d: string; color: string; strokeWidth: number }[]>([]);
  const [zoomLevel, setZoomLevel] = useState(1);

  const [currentPath, setCurrentPath] = useState<string>('');
  const [currentColor, setCurrentColor] = useState<string>('#222222');
  const [brushSize, setBrushSize] = useState<number>(5);
  const [eraserSize, setEraserSize] = useState<number>(10);
  const [isEraser, setIsEraser] = useState<boolean>(false);
  const [drawing, setDrawing] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [customColor, setCustomColor] = useState('#FF0000');
  const [hue, setHue] = useState(0);
  const [saturation, setSaturation] = useState(100);
  const [lightness, setLightness] = useState(50);
  const canvasRef = useRef<View>(null);
  // Refs mirror the in-progress stroke so touch handlers never act on
  // stale state (the source of ghost strokes), and guard saving
  // synchronously against double-taps before state re-renders.
  const currentPathRef = useRef('');
  const drawingRef = useRef(false);
  const savingRef = useRef(false);
  const scrollViewRef = useRef<ScrollView>(null);

  const colors = ['#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF', '#00FFFF', '#FFA500', '#800080'];

  // Fixed canvas dimensions for consistent zooming - Increased size for better working space
  const CANVAS_WIDTH = width - 30;
  const CANVAS_HEIGHT = height * 0.55; // Increased from 0.5 to 0.85 for more drawing space

  // Commit the in-progress stroke (if any) and clear the ghost path.
  // Every touch exit — end, cancel, second finger for zoom — goes
  // through here so a half-drawn stroke is never left floating
  // uncommitted on the canvas.
  const commitCurrentPath = () => {
    const committed = doodlePathForCommit(currentPathRef.current);
    currentPathRef.current = '';
    drawingRef.current = false;
    setCurrentPath('');
    setDrawing(false);
    if (committed) {
      setPaths((prev) => [
        ...prev,
        {
          d: committed,
          color: isEraser ? "#fff" : currentColor,
          strokeWidth: isEraser ? eraserSize : brushSize,
        },
      ]);
      setRedoStack([]);
    }
  };

  const handleTouchStart = (e: any) => {
    // Only start drawing if exactly one finger; a second finger means
    // zoom, so commit what was drawn instead of leaving a ghost.
    if (e.nativeEvent.touches.length === 1) {
      if (currentPathRef.current) commitCurrentPath();
      const { locationX, locationY } = e.nativeEvent;
      currentPathRef.current = `M${locationX},${locationY}`;
      drawingRef.current = true;
      setCurrentPath(currentPathRef.current);
      setDrawing(true);
    } else {
      commitCurrentPath();
    }
  };

  const handleTouchMove = (e: any) => {
    if (!drawingRef.current) return;
    if (e.nativeEvent.touches.length !== 1) return; // ignore if multi-touch
    const { locationX, locationY } = e.nativeEvent;
    currentPathRef.current += ` L${locationX},${locationY}`;
    setCurrentPath(currentPathRef.current);
  };

  const handleTouchEnd = () => {
    commitCurrentPath();
  };

  const handleTouchCancel = () => {
    commitCurrentPath();
  };

  const handleUndo = () => {
    if (paths.length > 0) {
      const newPaths = [...paths];
      const popped = newPaths.pop(); // remove last stroke
      if (popped) {
        setRedoStack((prev) => [...prev, popped]);
      }
      setPaths(newPaths);
    }
  };

  const handleRedo = () => {
    if (redoStack.length > 0) {
      const newRedoStack = [...redoStack];
      const restored = newRedoStack.pop();
      if (restored) {
        setPaths((prev) => [...prev, restored]);
      }
      setRedoStack(newRedoStack);
    }
  };


  const handleClear = () => {
    if (paths.length === 0 && !currentPath) return;
    Alert.alert('Clear Doodle', 'Remove the whole drawing? This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => {
        setPaths([]);
        setRedoStack([]);
        currentPathRef.current = '';
        drawingRef.current = false;
        setCurrentPath('');
        setDrawing(false);
      } },
    ]);
  };

  const handleColorSelect = (color: string) => {
    setCurrentColor(color);
    setIsEraser(false);
  };

  const toggleEraser = () => {
    setIsEraser(!isEraser);
  };

  // Color picker functions
  // Optimized HSL to Hex conversion with memoization
  const hslToHex = useCallback((h: number, s: number, l: number) => {
    l /= 100;
    const a = s * Math.min(l, 1 - l) / 100;
    const f = (n: number) => {
      const k = (n + h / 30) % 12;
      const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }, []);

  const hexToHsl = useCallback((hex: string) => {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;

    if (max === min) {
      h = s = 0;
    } else {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
        default: h = 0;
      }
      h /= 6;
    }

    return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
  }, []);

  const openColorPicker = useCallback(() => {
    const [h, s, l] = hexToHsl(currentColor);
    setHue(h);
    setSaturation(s);
    setLightness(l);
    setCustomColor(currentColor);
    setShowColorPicker(true);
  }, [currentColor, hexToHsl]);

  const applyCustomColor = useCallback(() => {
    setCurrentColor(customColor);
    setIsEraser(false);
    setShowColorPicker(false);
  }, [customColor]);

  const saveToGallery = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    try {
      if (canvasRef.current) {
        // Capture the canvas as an image
        const uri = await captureRef(canvasRef.current, {
          format: 'png',
          quality: 1.0,
        });

        // Use Sharing to avoid media permissions
        const isAvailable = await Sharing.isAvailableAsync();
        if (isAvailable) {
          await Sharing.shareAsync(uri, {
            mimeType: 'image/png',
            dialogTitle: 'Save Doodle',
            UTI: 'public.png',
          });
        } else {
          Alert.alert("Error", "Sharing is not available on this device");
        }
      }
    } catch (error) {
      logger.error('Error saving doodle:', error);
      Alert.alert('Error', 'Failed to save your doodle. Please try again.');
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  // Show fallback UI if Skia is not available (e.g., in Expo Go)
  if (!Canvas || !Path) {
    return (
      <View style={{ flex: 1, backgroundColor: '#F5F5F5', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
        <Text style={{ fontSize: 24, fontWeight: 'bold', marginBottom: 20, textAlign: 'center' }}>
          🎨 Doodle Feature
        </Text>
        <Text style={{ fontSize: 16, marginBottom: 30, textAlign: 'center', color: '#666' }}>
          The doodle feature requires a development build to work properly. It's not available in Expo Go.
        </Text>
        <Text style={{ fontSize: 14, marginBottom: 30, textAlign: 'center', color: '#888' }}>
          To use this feature, please create a development build or use a physical device build.
        </Text>
        <BackButton onPress={() => router.back()} accessibilityLabel="Go back" />
      </View>
    );
  }

  return (
    <View style={{
      flex: 1,
      backgroundColor: '#F5F5F5', // Light gray background
    }}>
      {/* Back Button - Top Left */}
      <View style={{ position: 'absolute', top: HEADER_TOP_PADDING, left: 20, zIndex: 10 }}>
        <BackButton onPress={() => router.back()} accessibilityLabel="Go back" />
      </View>

      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: 40, paddingHorizontal: 16, marginBottom: 10 }}>
        <View style={{ width: 80 }} />
        <Text style={{ color: '#35215E', fontSize: 35, fontWeight: 'bold', marginTop: 8, flex: 1, textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit>
          Digital Doodle
        </Text>
        <View style={{ width: 80 }} />
      </View>

      {/* Color Palette - Pastel Colors */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10, marginHorizontal: 16, justifyContent: 'center' }}>
        {colors.map((color, idx) => (
          <TouchableOpacity
            key={color}
            onPress={() => handleColorSelect(color)}
            hitSlop={{ top: 10, bottom: 10, left: 2, right: 2 }}
            accessibilityRole="button"
            accessibilityLabel={`Brush color ${color}`}
            accessibilityState={{ selected: currentColor === color && !isEraser }}
            style={{
              width: 25,
              height: 25,
              borderRadius: 18,
              backgroundColor: color,
              marginHorizontal: 4,
              borderWidth: currentColor === color && !isEraser ? 3 : 1,
              borderColor: currentColor === color && !isEraser ? '#7452C2' : '#CCCCCC',
              elevation: 2,
              shadowColor: '#AAAAAA',
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: 0.2,
              shadowRadius: 2,
            }}
          />
        ))}
        {/* Eraser Button */}
        <TouchableOpacity
          onPress={toggleEraser}
          hitSlop={{ top: 10, bottom: 10, left: 2, right: 2 }}
          accessibilityRole="button"
          accessibilityLabel="Eraser"
          accessibilityState={{ selected: isEraser }}
          style={{
            width: 25,
            height: 25,
            borderRadius: 18,
            backgroundColor: '#fff',
            marginHorizontal: 4,
            borderWidth: isEraser ? 3 : 1,
            borderColor: isEraser ? '#7452C2' : '#CCCCCC',
            justifyContent: 'center',
            alignItems: 'center',
            elevation: 2,
            shadowColor: '#AAAAAA',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.2,
            shadowRadius: 2,
          }}
        >
          <Text style={{ color: '#6B46C1', fontWeight: 'bold', fontSize: 12 }}>E</Text>
        </TouchableOpacity>

        {/* Custom Color Picker Button */}
        <TouchableOpacity
          onPress={openColorPicker}
          hitSlop={{ top: 10, bottom: 10, left: 2, right: 2 }}
          accessibilityRole="button"
          accessibilityLabel="Custom color picker"
          style={{
            width: 25,
            height: 25,
            borderRadius: 18,
            backgroundColor: '#fff',
            marginHorizontal: 4,
            borderWidth: 2,
            borderColor: '#7452C2',
            justifyContent: 'center',
            alignItems: 'center',
            elevation: 2,
            shadowColor: '#AAAAAA',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.2,
            shadowRadius: 2,
          }}
        >
          <Text style={{ color: '#8E6BBF', fontWeight: 'bold', fontSize: 14 }}>+</Text>
        </TouchableOpacity>
      </View>

      {/* Brush/Eraser Size Controls */}
      <View style={{ paddingHorizontal: 20, marginBottom: 15 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
          <Text style={{ color: '#6B46C1', fontSize: 14, width: 80, fontWeight: '600' }}>
            {isEraser ? 'Eraser' : 'Brush'} Size:
          </Text>
          <Text style={{ color: '#8E6BBF', fontSize: 14, fontWeight: 'bold', width: 30 }}>
            {isEraser ? eraserSize : brushSize}
          </Text>
          <Slider
            style={{ flex: 1, marginLeft: 10 }}
            minimumValue={1}
            maximumValue={isEraser ? 30 : 20}
            value={isEraser ? eraserSize : brushSize}
            onValueChange={(value) => {
              if (isEraser) {
                setEraserSize(Math.round(value));
              } else {
                setBrushSize(Math.round(value));
              }
            }}
            minimumTrackTintColor="#CCCCCC"
            maximumTrackTintColor="#EEEEEE"
            thumbTintColor="#7452C2"
          />
        </View>

        {/* Zoom Controls */}
<View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
  <Text style={{ color: '#6B46C1', fontSize: 14, width: 80, fontWeight: '600' }}>
    Zoom:
  </Text>
  <Text style={{ color: '#8E6BBF', fontSize: 14, fontWeight: 'bold', width: 40 }}>
    {zoomLevel.toFixed(1)}x
  </Text>
</View>

      </View>

      {/* Enhanced Canvas Area with Two-Finger Zoom */}
      <View style={{ flex: 1, paddingHorizontal: 10, paddingBottom: 80 }}>
        <ScrollView
          ref={scrollViewRef}
          style={{ flex: 1 }}
          contentContainerStyle={{
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '100%',
          }}
          minimumZoomScale={1}
          maximumZoomScale={3}
          bouncesZoom={true}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          pinchGestureEnabled={true}
          scrollEnabled={false}
          centerContent={true}

        >
          <View
            ref={canvasRef}
            style={{
              backgroundColor: '#fff',
              borderRadius: 12,
              overflow: 'hidden',
              width: CANVAS_WIDTH,
              height: CANVAS_HEIGHT,
              elevation: 4,
              shadowColor: '#AAAAAA',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.2,
              shadowRadius: 4,
              borderWidth: 2,
              borderColor: '#CCCCCC',
            }}
          >
            <TouchableWithoutFeedback>
              <View style={{ width: '100%', height: '100%', }}>
                <ReactNativeZoomableView
                  maxZoom={5.5}
                  minZoom={1}
                  zoomStep={0.5}
                  initialZoom={1}
                  bindToBorders={true}
                  panEnabled={false}
                  style={{flex: 1, display: 'flex',  width: "100%"}}
                  onZoomAfter={(event, gestureState, zoomableViewEventObject) => {
                    setZoomLevel(zoomableViewEventObject.zoomLevel);
                  }}
                >
                <Canvas
                  style={{ width: '100%', height: '100%', }}
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                  onTouchCancel={handleTouchCancel}
                >
                  {paths.map((p, i) => (
                    <Path
                      key={i}
                      path={p.d}
                      color={p.color}
                      style="stroke"
                      strokeWidth={p.strokeWidth}
                      strokeCap="round"
                      strokeJoin="round"
                    />
                  ))}
                  {drawing && currentPath ? (
                    <Path
                      path={doodlePathForCommit(currentPath) ?? currentPath}
                      color={isEraser ? '#fff' : currentColor}
                      style="stroke"
                      strokeWidth={isEraser ? eraserSize : brushSize}
                      strokeCap="round"
                      strokeJoin="round"
                    />
                  ) : null}
                </Canvas>
                </ReactNativeZoomableView>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </ScrollView>
      </View>

      {/* Bottom Controls */}
      <View style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 40,
        justifyContent: 'space-around',
        paddingHorizontal: 20,
        paddingVertical: 15,
        backgroundColor: '#EEEEEE',
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        borderTopWidth: 2,
        borderTopColor: '#CCCCCC',
      }}>
        <TouchableOpacity
          onPress={handleClear}
          accessibilityRole="button"
          accessibilityLabel="Clear doodle"
          style={{
            backgroundColor: '#FCA5A5',
            paddingVertical: 12,
            paddingHorizontal: 24,
            borderRadius: 12,
            elevation: 2,
            shadowColor: '#F87171',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.2,
            shadowRadius: 2,
          }}
        >
          <Text style={{ fontSize: 24 }}>🗑️</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={saveToGallery}
          disabled={isSaving}
          accessibilityRole="button"
          accessibilityLabel="Save or share doodle"
          accessibilityState={{ disabled: isSaving, busy: isSaving }}
          style={{
            backgroundColor: '#A7F3D0',
            paddingVertical: 12,
            paddingHorizontal: 24,
            borderRadius: 12,
            elevation: 2,
            shadowColor: '#6EE7B7',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.2,
            shadowRadius: 2,
          }}
        >
          <Text style={{ fontSize: 24 }}>💾</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleUndo}
          accessibilityRole="button"
          accessibilityLabel="Undo stroke"
          disabled={paths.length === 0}
          style={{
            backgroundColor: paths.length === 0 ? "#E5E7EB" : "#FDE68A",
            paddingVertical: 12,
            paddingHorizontal: 24,
            borderRadius: 12,
          }}
        >
          <Text style={{ fontSize: 24, opacity: paths.length === 0 ? 0.3 : 1 }}>↩️</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleRedo}
          accessibilityRole="button"
          accessibilityLabel="Redo stroke"
          disabled={redoStack.length === 0}
          style={{
            backgroundColor: redoStack.length === 0 ? "#E5E7EB" : "#BFDBFE",
            paddingVertical: 12,
            paddingHorizontal: 24,
            borderRadius: 12,
          }}
        >
          <Text style={{ fontSize: 24, opacity: redoStack.length === 0 ? 0.3 : 1 }}>↪️</Text>
        </TouchableOpacity>

      </View>

      {/* VS Code Style Color Picker Modal */}
      <Modal
        visible={showColorPicker}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowColorPicker(false)}
      >
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 20 }} keyboardShouldPersistTaps="handled">
          <View style={{
            backgroundColor: '#fff',
            borderRadius: 16,
            padding: 24,
            width: '100%',
            maxWidth: 350,
            elevation: 10,
            shadowColor: '#E8B4C4',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.3,
            shadowRadius: 8,
          }}>
            <Text style={{
              fontSize: 20,
              fontWeight: 'bold',
              color: '#35215E',
              textAlign: 'center',
              marginBottom: 20,
            }}>
              🎨 Custom Color Picker
            </Text>

            {/* Color Preview */}
            <View style={{
              alignItems: 'center',
              marginBottom: 20,
            }}>
              <View style={{
                width: 80,
                height: 80,
                borderRadius: 40,
                backgroundColor: customColor,
                borderWidth: 3,
                borderColor: '#CCCCCC',
                elevation: 4,
                shadowColor: '#AAAAAA',
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.3,
                shadowRadius: 4,
              }} />
              <Text style={{
                fontSize: 16,
                fontWeight: 'bold',
                color: '#35215E',
                marginTop: 8,
              }}>
                {customColor.toUpperCase()}
              </Text>
            </View>

            {/* Hue Slider */}
            <View style={{ marginBottom: 16 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#35215E', marginBottom: 8 }}>
                Hue: {hue}°
              </Text>
              <Slider
                style={{ width: '100%', height: 40 }}
                minimumValue={0}
                maximumValue={360}
                value={hue}
                onValueChange={(value) => {
                  const newHue = Math.round(value);
                  setHue(newHue);
                  setCustomColor(hslToHex(newHue, saturation, lightness));
                }}
                minimumTrackTintColor="#FF0000"
                maximumTrackTintColor="#CCCCCC"
                thumbTintColor="#7452C2"
                step={1}
              />
            </View>

            {/* Saturation Slider */}
            <View style={{ marginBottom: 16 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#35215E', marginBottom: 8 }}>
                Saturation: {saturation}%
              </Text>
              <Slider
                style={{ width: '100%', height: 40 }}
                minimumValue={0}
                maximumValue={100}
                value={saturation}
                onValueChange={(value) => {
                  const newSaturation = Math.round(value);
                  setSaturation(newSaturation);
                  setCustomColor(hslToHex(hue, newSaturation, lightness));
                }}
                minimumTrackTintColor="#CCCCCC"
                maximumTrackTintColor="#7452C2"
                thumbTintColor="#7452C2"
                step={1}
              />
            </View>

            {/* Lightness Slider */}
            <View style={{ marginBottom: 20 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#6B46C1', marginBottom: 8 }}>
                Lightness: {lightness}%
              </Text>
              <Slider
                style={{ width: '100%', height: 40 }}
                minimumValue={0}
                maximumValue={100}
                value={lightness}
                onValueChange={(value) => {
                  const newLightness = Math.round(value);
                  setLightness(newLightness);
                  setCustomColor(hslToHex(hue, saturation, newLightness));
                }}
                minimumTrackTintColor="#000"
                maximumTrackTintColor="#fff"
                thumbTintColor="#7452C2"
                step={1}
              />
            </View>

            {/* Hex Input */}
            <View style={{ marginBottom: 20 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#35215E', marginBottom: 8 }}>
                Hex Code:
              </Text>
              <TextInput
                style={{
                  borderWidth: 2,
                  borderColor: '#CCCCCC',
                  borderRadius: 8,
                  padding: 12,
                  fontSize: 16,
                  color: '#35215E',
                  backgroundColor: '#FFFFFF',
                }}
                value={customColor}
                onChangeText={(text) => {
                  const upperText = text.toUpperCase();
                  if (/^#[0-9A-F]{0,6}$/i.test(upperText)) {
                    setCustomColor(upperText);
                    if (upperText.length === 7) {
                      const [h, s, l] = hexToHsl(upperText);
                      setHue(h);
                      setSaturation(s);
                      setLightness(l);
                    }
                  }
                }}
                placeholder="#FF0000"
                maxLength={7}
                autoCapitalize="characters"
              />
            </View>

            {/* Action Buttons */}
            <View style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              gap: 12,
            }}>
              <TouchableOpacity
                onPress={() => setShowColorPicker(false)}
                style={{
                  flex: 1,
                  backgroundColor: '#FCA5A5',
                  paddingVertical: 12,
                  borderRadius: 8,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#C94F6D', fontSize: 16, fontWeight: 'bold' }}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={applyCustomColor}
                disabled={customColor.length !== 7}
                accessibilityState={{ disabled: customColor.length !== 7 }}
                style={{
                  flex: 1,
                  opacity: customColor.length !== 7 ? 0.5 : 1,
                  backgroundColor: '#A7F3D0',
                  paddingVertical: 12,
                  borderRadius: 8,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#059669', fontSize: 16, fontWeight: 'bold' }}>Apply</Text>
              </TouchableOpacity>
            </View>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

    </View>
  );
}
