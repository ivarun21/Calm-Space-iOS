import { useState, useRef } from "react";
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Image, StatusBar, useWindowDimensions } from "react-native";
import * as Sharing from "expo-sharing";
import Svg, { Path } from "react-native-svg";
import { mandalaTemplates } from "@/constants/data/mandala-data";
import { MandalaTemplate } from "@/types/MandalaTemplateType";
import ColorPickerModal from "@/components/ColorPicker";
import { captureRef } from "react-native-view-shot";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/Colors";
import { BackButton } from "@/components/BackButton";

import { ReactNativeZoomableView } from "@openspacelabs/react-native-zoomable-view";
import { Alert } from '@/lib/appAlert';

// Surrounding UI only (header, template strip, colour tray, canvas card,
// action buttons) in the app's yellowish + purple forced-light theme.
// The mandala artwork, its paths, the colour palette and the colouring
// logic below are unchanged.
const SampleMandala = () => {
  const { width: windowWidth } = useWindowDimensions();
  // Canvas fits the phone instead of a fixed 400px box overflowing it.
  const canvasSize = Math.max(240, Math.min(400, windowWidth - 64));
  const [selectedTemplate, setSelectedTemplate] = useState<MandalaTemplate | null>(null);
  const [pathColors, setPathColors] = useState<Record<number, string>>({});
  const [zoomLevel, setZoomLevel] = useState(1);

  const [showColorPicker, setShowColorPicker] = useState(false);
  const [selectedColor, setSelectedColor] = useState<string>("#FF0000");

  const predefinedColors = [
    "#000000",
    "#FF0000",
    "#00FF00",
    "#0000FF",
    "#FFFF00",
    "#FF00FF",
    "#00FFFF",
    "#FFA500",
    "#800080",
    "#FFC0CB",
    "#A52A2A",
    "#808080",
    "#FF6B6B",
    "#4ECDC4",
    "#45B7D1",
    "#96CEB4",
    "#FFEAA7",
    "#DDA0DD",
  ];

  const handlePress = (id: number) => {
    if (!selectedTemplate) return;
    setPathColors((prev) => ({ ...prev, [id]: selectedColor }));
  };

  // inside your component
  const svgRef = useRef<View | null>(null);

  const saveSvgToGallery = async () => {
    try {
      if (svgRef.current) {
        // Capture the SVG as an image
        const uri = await captureRef(svgRef.current, {
          format: "png",
          quality: 1,
        });

        // Use Sharing to avoid broad media permissions
        const isAvailable = await Sharing.isAvailableAsync();
        if (isAvailable) {
          await Sharing.shareAsync(uri, {
            mimeType: 'image/png',
            dialogTitle: 'Save Mandala',
            UTI: 'public.png',
          });
        } else {
          Alert.alert("Error", "Sharing is not available on this device");
        }
      }
    } catch (error) {
      console.error("Error saving SVG:", error);
      Alert.alert("Error", "Failed to save your mandala.");
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <BackButton />
          <View style={styles.headerText}>
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>Mandala Colouring</Text>
            <Text style={styles.subtitle} numberOfLines={2}>Pick a design, choose a colour, tap a part to fill it.</Text>
          </View>
          <View style={styles.sunDot} />
        </View>

        {/* Template selection */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Choose a template</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.templateRow}>
            {mandalaTemplates.map((template) => (
              <TouchableOpacity
                key={template.id}
                style={[
                  styles.templateItem,
                  selectedTemplate?.id === template.id && styles.selectedTemplate,
                ]}
                onPress={() => {
                  setSelectedTemplate(template);
                  setPathColors({});
                }}
                accessibilityRole="button"
                accessibilityLabel={`Template ${template.name}`}
                accessibilityState={{ selected: selectedTemplate?.id === template.id }}
              >
                <View style={styles.templatePreview}>
                  <Image
                    source={template.image_url}
                    style={styles.previewCanvas}
                    resizeMode="contain"
                  />
                </View>
                <Text style={styles.templateName} numberOfLines={2}>{template.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Colour tray */}
        <View style={styles.card}>
          <View style={styles.trayHeader}>
            <Text style={styles.sectionTitle}>Colours</Text>
            <View style={styles.selectedColourWrap}>
              <View style={[styles.selectedColourDot, { backgroundColor: selectedColor }]} />
              <Text style={styles.selectedColourText}>{selectedColor}</Text>
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.colourRow}>
            {predefinedColors.map((color) => (
              <TouchableOpacity
                key={color}
                onPress={() => setSelectedColor(color)}
                style={[
                  styles.colorCircle,
                  { backgroundColor: color },
                  selectedColor === color && styles.selectedColorCircle,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Colour ${color}`}
                accessibilityState={{ selected: selectedColor === color }}
              />
            ))}
            <TouchableOpacity
              onPress={() => setShowColorPicker(true)}
              style={[styles.colorCircle, styles.addColorCircle]}
              accessibilityRole="button"
              accessibilityLabel="Custom colour"
            >
              <Ionicons name="add" size={20} color={Colors.primary} />
            </TouchableOpacity>
          </ScrollView>
        </View>

        {/* Canvas */}
        <View style={styles.canvasCard}>
          {selectedTemplate ? (
            <>
              <View
                style={[
                  styles.canvasBox,
                  { width: canvasSize, height: canvasSize },
                ]}
              >
                <ReactNativeZoomableView
                  maxZoom={5}
                  minZoom={1}
                  zoomStep={0.5}
                  initialZoom={1}
                  bindToBorders={true}
                  style={styles.zoomable}
                  onZoomAfter={(event, gestureState, zoomableViewEventObject) => {
                    setZoomLevel(zoomableViewEventObject.zoomLevel);
                  }}
                >
                  <View
                    ref={svgRef}
                    collapsable={false} // <-- very important for captureRef to work
                    style={{
                      width: canvasSize,
                      height: canvasSize,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Svg
                      width="100%"
                      height="100%"
                      viewBox="5 5 500 500"
                      preserveAspectRatio="xMidYMid meet"
                    >
                      {selectedTemplate.path.map((p) => (
                        <Path
                          key={p.id}
                          d={p.d}
                          onPressIn={() => handlePress(p.id)}
                          fill={pathColors[p.id] || p.defaultFill}
                          stroke="black"
                          strokeWidth={selectedTemplate.strokeWidth}
                        />
                      ))}
                    </Svg>
                  </View>
                </ReactNativeZoomableView>
              </View>
              <Text style={styles.canvasHint}>
                Tap a part to colour it · Pinch to zoom{zoomLevel > 1 ? ` · ${zoomLevel.toFixed(1)}x` : ''}
              </Text>
            </>
          ) : (
            <View style={[styles.emptyCanvas, { width: canvasSize, minHeight: Math.min(canvasSize, 280) }]}>
              <Ionicons name="flower-outline" size={44} color={Colors.secondary} />
              <Text style={styles.emptyTitle}>Your mandala will appear here</Text>
              <Text style={styles.emptyText}>Select a template above to start colouring.</Text>
            </View>
          )}
        </View>

        {/* Actions */}
        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.saveButton, !selectedTemplate && styles.buttonDisabled]}
            disabled={!selectedTemplate}
            onPress={() => {
              saveSvgToGallery();
            }}
            accessibilityRole="button"
            accessibilityLabel="Save as image"
            accessibilityState={{ disabled: !selectedTemplate }}
          >
            <Ionicons name="share-outline" size={18} color={Colors.white} />
            <Text style={styles.saveButtonText} numberOfLines={1}>Save as image</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.clearButton, !selectedTemplate && styles.buttonDisabled]}
            onPress={() => {
              setSelectedTemplate(null);
            }}
            disabled={!selectedTemplate}
            accessibilityRole="button"
            accessibilityLabel="Clear template"
            accessibilityState={{ disabled: !selectedTemplate }}
          >
            <Ionicons name="refresh-outline" size={18} color={Colors.primary} />
            <Text style={styles.clearButtonText} numberOfLines={1}>Clear</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Custom color modal */}
      <ColorPickerModal
        visible={showColorPicker}
        initialColor={selectedColor}
        onApply={(color) => setSelectedColor(color)}
        onClose={() => setShowColorPicker(false)}
      />
    </View>
  );
};

export default SampleMandala;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: Math.max(40, (StatusBar.currentHeight ?? 0) + 16),
    paddingHorizontal: 16,
    paddingBottom: 28,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "rgba(255,255,255,0.94)",
    borderRadius: 26,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: Colors.accentLight,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 14,
    elevation: 5,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 20,
    fontWeight: "800",
    color: Colors.text,
  },
  subtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  sunDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.sunGlow,
    flexShrink: 0,
  },
  card: {
    backgroundColor: "rgba(255,255,255,0.94)",
    borderRadius: 24,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: Colors.accentLight,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 3,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.text,
    marginBottom: 10,
  },
  templateRow: {
    gap: 10,
    paddingRight: 4,
  },
  templateItem: {
    alignItems: "center",
    padding: 10,
    borderRadius: 18,
    backgroundColor: Colors.backgroundLight,
    borderWidth: 2,
    borderColor: Colors.accentLight,
    width: 92,
    minHeight: 112,
  },
  selectedTemplate: {
    borderColor: Colors.primary,
    backgroundColor: Colors.sunGlowSoft,
  },
  templatePreview: {
    width: 64,
    height: 64,
    borderRadius: 14,
    backgroundColor: Colors.white,
    marginBottom: 8,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: Colors.accentLight,
  },
  previewCanvas: {
    width: "100%",
    height: "100%",
  },
  templateName: {
    fontSize: 11,
    lineHeight: 14,
    color: Colors.textSecondary,
    textAlign: "center",
    fontWeight: "600",
    maxWidth: 76,
  },
  trayHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  selectedColourWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.background,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.accentLight,
    paddingVertical: 4,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  selectedColourDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.accentLight,
  },
  selectedColourText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.textSecondary,
  },
  colourRow: {
    alignItems: "center",
    gap: 10,
    paddingVertical: 4,
    paddingRight: 4,
  },
  colorCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: Colors.accentLight,
    alignItems: "center",
    justifyContent: "center",
  },
  selectedColorCircle: {
    borderWidth: 3,
    borderColor: Colors.primary,
  },
  addColorCircle: {
    backgroundColor: Colors.sunGlowSoft,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderStyle: "dashed",
  },
  canvasCard: {
    backgroundColor: "rgba(255,255,255,0.94)",
    borderRadius: 24,
    padding: 16,
    alignItems: "center",
    borderWidth: 1,
    borderColor: Colors.accentLight,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 3,
  },
  canvasBox: {
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.backgroundLight,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.accentLight,
  },
  zoomable: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  canvasHint: {
    marginTop: 10,
    fontSize: 12,
    color: Colors.textSecondary,
    textAlign: "center",
  },
  emptyCanvas: {
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 24,
    borderRadius: 18,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: Colors.secondaryLight,
    backgroundColor: Colors.backgroundLight,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: Colors.text,
    textAlign: "center",
  },
  emptyText: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.textSecondary,
    textAlign: "center",
  },
  actions: {
    flexDirection: "row",
    gap: 12,
  },
  saveButton: {
    flex: 1.4,
    minWidth: 0,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.buttonPrimary,
    borderRadius: 18,
    paddingHorizontal: 14,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  saveButtonText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: "700",
    flexShrink: 1,
  },
  clearButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.white,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: Colors.accentLight,
    paddingHorizontal: 14,
  },
  clearButtonText: {
    color: Colors.primary,
    fontSize: 15,
    fontWeight: "700",
    flexShrink: 1,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
});
