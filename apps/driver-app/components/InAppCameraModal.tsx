import React, { useState, useRef, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  StatusBar,
  Alert,
  AppState,
} from 'react-native';
import { CameraView, CameraType, FlashMode, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export interface InAppCameraModalProps {
  visible: boolean;
  title?: string;
  subtitle?: string;
  initialFacing?: 'front' | 'back';
  onCapture: (uri: string) => void;
  onClose: () => void;
}

export function InAppCameraModal({
  visible,
  title = 'Capture Photo',
  subtitle,
  initialFacing = 'back',
  onCapture,
  onClose,
}: InAppCameraModalProps) {
  const insets = useSafeAreaInsets();
  const topPad = Math.max(insets.top, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 12);
  const bottomPad = Math.max(insets.bottom, 20);

  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>(initialFacing);
  const [flash, setFlash] = useState<FlashMode>('off');
  const [capturing, setCapturing] = useState(false);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraMountError, setCameraMountError] = useState<string | null>(null);
  const [cameraMountNonce, setCameraMountNonce] = useState(0);
  const cameraRef = useRef<CameraView | null>(null);
  const takingRef = useRef(false);

  useEffect(() => {
    if (visible) {
      setFacing(initialFacing);
      setFlash('off');
      setPreviewUri(null);
      setCapturing(false);
      takingRef.current = false;
      setCameraReady(false);
      setCameraMountError(null);
      setCameraMountNonce((n) => n + 1);
      if (!permission?.granted) {
        requestPermission().catch(() => {});
      }
    } else {
      takingRef.current = false;
      StatusBar.setBarStyle('dark-content', false);
      if (Platform.OS === 'android') {
        StatusBar.setBackgroundColor('#ffffff', false);
        StatusBar.setTranslucent(false);
      }
    }
  }, [visible, initialFacing]);

  // Safety fallback: some Android OEM CameraX builds skip onCameraReady inside Modals
  useEffect(() => {
    if (!visible || previewUri || !permission?.granted || cameraReady || cameraMountError) return;
    const timer = setTimeout(() => {
      setCameraReady(true);
    }, 700);
    return () => clearTimeout(timer);
  }, [visible, previewUri, permission?.granted, cameraReady, cameraMountError, cameraMountNonce]);

  // Re-bind camera cleanly when app returns from background while camera modal is open
  useEffect(() => {
    if (!visible) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && !previewUri) {
        setCameraReady(false);
        setCameraMountError(null);
        setCameraMountNonce((n) => n + 1);
      }
    });
    return () => sub.remove();
  }, [visible, previewUri]);

  const handleTakePicture = async () => {
    if (takingRef.current || capturing || !cameraRef.current) return;
    takingRef.current = true;
    setCapturing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.28,
        base64: false,
        exif: false,
      });
      if (photo?.uri) {
        setPreviewUri(photo.uri);
      } else {
        Alert.alert('Camera Notice', 'Could not capture photo. Please try again.');
      }
    } catch (err: any) {
      console.warn('[InAppCameraModal] takePictureAsync error:', err);
      Alert.alert(
        'Camera Error',
        err?.message || 'Unable to capture photo right now. Please retry.'
      );
    } finally {
      takingRef.current = false;
      setCapturing(false);
    }
  };

  const handleConfirm = () => {
    if (!previewUri) return;
    const uri = previewUri;
    setPreviewUri(null);
    onCapture(uri);
  };

  const cycleFlash = () => {
    setFlash((prev) => (prev === 'off' ? 'on' : prev === 'on' ? 'auto' : 'off'));
  };

  const toggleFacing = () => {
    setFacing((prev) => (prev === 'front' ? 'back' : 'front'));
    setFlash('off');
    setCameraReady(false);
    setCameraMountError(null);
    setCameraMountNonce((n) => n + 1);
  };

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        {/* Top Bar */}
        <View style={[styles.topBar, { paddingTop: topPad + 8 }]}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={onClose}
            activeOpacity={0.75}
            accessibilityLabel="Close camera"
          >
            <Ionicons name="close" size={24} color="#ffffff" />
          </TouchableOpacity>

          <View style={styles.titleWrap}>
            <Text style={styles.titleText} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={styles.subtitleText} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>

          {!previewUri && permission?.granted ? (
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={facing === 'back' ? cycleFlash : toggleFacing}
              activeOpacity={0.75}
              accessibilityLabel={facing === 'back' ? 'Toggle flash' : 'Switch camera'}
            >
              {facing === 'back' ? (
                <Ionicons
                  name={flash === 'on' ? 'flash' : flash === 'auto' ? 'flash-outline' : 'flash-off'}
                  size={22}
                  color={flash === 'off' ? '#cbd5e1' : '#f59e0b'}
                />
              ) : (
                <Ionicons name="camera-reverse-outline" size={22} color="#ffffff" />
              )}
            </TouchableOpacity>
          ) : (
            <View style={styles.iconBtnPlaceholder} />
          )}
        </View>

        {/* Body: Permission Gate / Preview / Live Camera */}
        {!permission ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#f0750f" />
            <Text style={styles.infoText}>Preparing camera...</Text>
          </View>
        ) : !permission.granted ? (
          <View style={styles.centerBox}>
            <View style={styles.permIconCircle}>
              <Ionicons name="camera-outline" size={38} color="#f0750f" />
            </View>
            <Text style={styles.permTitle}>Camera Permission Needed</Text>
            <Text style={styles.permDesc}>
              Allow Kandy Cabs Driver to access your camera to capture live verification and odometer photos.
            </Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => requestPermission().catch(() => {})}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryBtnText}>Allow Camera</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => Linking.openSettings().catch(() => {})}
              activeOpacity={0.8}
            >
              <Text style={styles.secondaryBtnText}>Open App Settings</Text>
            </TouchableOpacity>
          </View>
        ) : previewUri ? (
          <View style={styles.cameraStage}>
            <Image source={{ uri: previewUri }} style={styles.previewImage} resizeMode="contain" />
            <View style={[styles.previewActions, { paddingBottom: bottomPad + 8 }]}>
              <TouchableOpacity
                style={styles.retakeBtn}
                onPress={() => setPreviewUri(null)}
                activeOpacity={0.85}
              >
                <Ionicons name="refresh" size={20} color="#ffffff" />
                <Text style={styles.retakeBtnText}>Retake</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.usePhotoBtn}
                onPress={handleConfirm}
                activeOpacity={0.85}
              >
                <Ionicons name="checkmark-circle" size={20} color="#ffffff" />
                <Text style={styles.usePhotoBtnText}>Use Photo</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : cameraMountError ? (
          <View style={styles.centerBox}>
            <View style={styles.permIconCircle}>
              <Ionicons name="warning-outline" size={38} color="#f0750f" />
            </View>
            <Text style={styles.permTitle}>Camera Preview Interrupted</Text>
            <Text style={styles.permDesc}>{cameraMountError}</Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => {
                setCameraMountError(null);
                setCameraReady(false);
                setCameraMountNonce((n) => n + 1);
              }}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryBtnText}>Retry Camera</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.cameraStage}>
            <CameraView
              key={`${facing}-${cameraMountNonce}`}
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing={facing}
              flash={flash}
              onCameraReady={() => setCameraReady(true)}
              onMountError={(e) => {
                setCameraMountError(e?.message || 'Camera failed to start on this device.');
              }}
            />

            {/* Subtle Center Framing Guide */}
            <View style={styles.frameOverlay} pointerEvents="none">
              <View style={styles.frameBox}>
                <View style={[styles.corner, styles.cornerTL]} />
                <View style={[styles.corner, styles.cornerTR]} />
                <View style={[styles.corner, styles.cornerBL]} />
                <View style={[styles.corner, styles.cornerBR]} />
              </View>
            </View>

            {/* Bottom Controls */}
            <View style={[styles.bottomControls, { paddingBottom: bottomPad + 10 }]}>
              <View style={styles.sideSlot}>
                <TouchableOpacity
                  style={styles.sideBtn}
                  onPress={toggleFacing}
                  activeOpacity={0.8}
                  accessibilityLabel="Flip camera"
                >
                  <Ionicons name="camera-reverse" size={24} color="#ffffff" />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[styles.shutterOuter, (!cameraReady || capturing) && { opacity: 0.6 }]}
                onPress={handleTakePicture}
                disabled={!cameraReady || capturing}
                activeOpacity={0.75}
                accessibilityLabel="Take picture"
              >
                <View style={styles.shutterInner}>
                  {capturing ? <ActivityIndicator size="small" color="#0f172a" /> : null}
                </View>
              </TouchableOpacity>

              <View style={styles.sideSlot} />
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    zIndex: 10,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnPlaceholder: {
    width: 40,
    height: 40,
  },
  titleWrap: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  titleText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  subtitleText: {
    color: '#cbd5e1',
    fontSize: 11.5,
    marginTop: 2,
  },
  cameraStage: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#000000',
  },
  frameOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 90,
  },
  frameBox: {
    width: '82%',
    aspectRatio: 4 / 3,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderColor: '#f0750f',
    borderWidth: 3,
  },
  cornerTL: { top: 0, left: 0, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 8 },
  cornerTR: { top: 0, right: 0, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 8 },
  cornerBL: { bottom: 0, left: 0, borderRightWidth: 0, borderTopWidth: 0, borderBottomLeftRadius: 8 },
  cornerBR: { bottom: 0, right: 0, borderLeftWidth: 0, borderTopWidth: 0, borderBottomRightRadius: 8 },
  bottomControls: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingTop: 18,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  sideSlot: {
    width: 52,
    alignItems: 'center',
  },
  sideBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewImage: {
    flex: 1,
    width: '100%',
    backgroundColor: '#000000',
  },
  previewActions: {
    flexDirection: 'row',
    gap: 14,
    paddingHorizontal: 20,
    paddingTop: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
  },
  retakeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#334155',
  },
  retakeBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  usePhotoBtn: {
    flex: 1.3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#f0750f',
  },
  usePhotoBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  infoText: {
    color: '#cbd5e1',
    marginTop: 14,
    fontSize: 14,
  },
  permIconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: 'rgba(240, 117, 15, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  permTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  permDesc: {
    color: '#cbd5e1',
    fontSize: 13.5,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  primaryBtn: {
    marginTop: 22,
    width: '100%',
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#f0750f',
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    marginTop: 10,
    width: '100%',
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#475569',
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: '#e2e8f0',
    fontSize: 14,
    fontWeight: '600',
  },
});
