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
import * as ImagePicker from 'expo-image-picker';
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
  const [facingSynced, setFacingSynced] = useState(false);
  const [flash, setFlash] = useState<FlashMode>('off');
  const [capturing, setCapturing] = useState(false);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [modalSettled, setModalSettled] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [showSlowFallback, setShowSlowFallback] = useState(false);
  const [cameraMountError, setCameraMountError] = useState<string | null>(null);
  const [cameraMountNonce, setCameraMountNonce] = useState(0);
  const [launchingSystemCamera, setLaunchingSystemCamera] = useState(false);
  const autoRetriedRef = useRef(false);
  const autoFallbackRef = useRef(false);
  const cameraRef = useRef<CameraView | null>(null);
  const takingRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);
  const launchingSystemCameraRef = useRef(false);

  useEffect(() => {
    if (visible) {
      setFacingSynced(initialFacing === facing);
      setFacing(initialFacing);
      setFlash('off');
      setPreviewUri(null);
      setCapturing(false);
      takingRef.current = false;
      setCameraReady(false);
      setShowSlowFallback(false);
      setCameraMountError(null);
      setModalSettled(false);
      setLaunchingSystemCamera(false);
      autoRetriedRef.current = false;
      autoFallbackRef.current = false;
      if (!permission?.granted) {
        requestPermission().catch(() => {});
      }
      const settleTimer = setTimeout(() => {
        setModalSettled(true);
      }, 260);
      return () => clearTimeout(settleTimer);
    } else {
      takingRef.current = false;
      setFacingSynced(false);
      setModalSettled(false);
      setCameraReady(false);
      setShowSlowFallback(false);
      setLaunchingSystemCamera(false);
      autoRetriedRef.current = false;
      autoFallbackRef.current = false;
      StatusBar.setBarStyle('dark-content', false);
      if (Platform.OS === 'android') {
        StatusBar.setBackgroundColor('#ffffff', false);
        StatusBar.setTranslucent(false);
      }
    }
  }, [visible, initialFacing]);

  useEffect(() => {
    if (visible && !facingSynced && facing === initialFacing) {
      setFacingSynced(true);
    }
  }, [visible, facingSynced, facing, initialFacing]);

  // If CameraX fails to fire onCameraReady on an OEM device (e.g. Vivo/Oppo/Realme):
  // 1) At 1.8s: show the manual fallback button and auto-retry CameraX binding once.
  // 2) At 3.8s: if still stuck black, unmount CameraView and auto-open the native phone camera so the driver is never blocked.
  useEffect(() => {
    if (
      !visible ||
      !modalSettled ||
      previewUri ||
      !permission?.granted ||
      cameraReady ||
      cameraMountError ||
      launchingSystemCamera
    ) {
      return;
    }

    const slowTimer = setTimeout(() => {
      setShowSlowFallback(true);
      if (!autoRetriedRef.current) {
        autoRetriedRef.current = true;
        setCameraMountNonce((n) => n + 1);
      }
    }, 1800);

    const autoFallbackTimer = setTimeout(() => {
      if (autoRetriedRef.current && !autoFallbackRef.current && !launchingSystemCameraRef.current) {
        autoFallbackRef.current = true;
        handleSystemCameraFallback();
      }
    }, 3800);

    return () => {
      clearTimeout(slowTimer);
      clearTimeout(autoFallbackTimer);
    };
  }, [
    visible,
    modalSettled,
    previewUri,
    permission?.granted,
    cameraReady,
    cameraMountError,
    cameraMountNonce,
    launchingSystemCamera,
  ]);

  // Re-bind camera cleanly only when returning from genuine background (not permission popups or system camera launch)
  useEffect(() => {
    if (!visible) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;
      if (
        prevState === 'background' &&
        nextState === 'active' &&
        !previewUri &&
        !launchingSystemCameraRef.current
      ) {
        setCameraReady(false);
        setShowSlowFallback(false);
        setCameraMountError(null);
        setCameraMountNonce((n) => n + 1);
      }
    });
    return () => sub.remove();
  }, [visible, previewUri]);

  const handleSystemCameraFallback = async () => {
    if (capturing || takingRef.current || launchingSystemCameraRef.current) return;
    launchingSystemCameraRef.current = true;
    // Unmount in-app CameraView first so Android CameraX releases the camera hardware lock
    setLaunchingSystemCamera(true);
    setCameraReady(false);
    try {
      await new Promise((resolve) => setTimeout(resolve, 180));
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Permission Needed', 'Please allow camera permission in settings.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.35,
        allowsEditing: false,
        cameraType:
          facing === 'front' ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
      });
      if (!res.canceled && res.assets?.[0]?.uri) {
        setCameraMountError(null);
        setPreviewUri(res.assets[0].uri);
      }
    } catch (err: any) {
      console.warn('[InAppCameraModal] System camera fallback error:', err);
      Alert.alert('Camera Error', err?.message || 'Unable to open phone camera.');
    } finally {
      launchingSystemCameraRef.current = false;
      setLaunchingSystemCamera(false);
    }
  };

  const handleTakePicture = async () => {
    if (takingRef.current || capturing || !cameraRef.current) return;
    takingRef.current = true;
    setCapturing(true);
    try {
      let photo = await cameraRef.current
        .takePictureAsync({
          quality: 0.3,
          base64: false,
          exif: false,
        })
        .catch(() => null);

      // Some Android CameraX HALs fail orientation EXIF post-processing; retry once with skipProcessing
      if (!photo?.uri && cameraRef.current) {
        photo = await cameraRef.current
          .takePictureAsync({
            quality: 0.3,
            base64: false,
            exif: false,
            skipProcessing: true,
          })
          .catch((retryErr: any) => {
            throw retryErr;
          });
      }

      if (photo?.uri) {
        setPreviewUri(photo.uri);
      } else {
        Alert.alert('Camera Error', 'Failed to capture image. You can retry or use your phone camera.', [
          {
            text: 'Retry In-App',
            onPress: () => {
              setCameraReady(false);
              setShowSlowFallback(false);
              setCameraMountNonce((n) => n + 1);
            },
          },
          { text: 'Use Phone Camera', onPress: handleSystemCameraFallback },
        ]);
      }
    } catch (err: any) {
      console.warn('[InAppCameraModal] takePictureAsync error:', err);
      Alert.alert(
        'Camera Error',
        'Failed to capture image on in-app camera. Would you like to use your phone camera?',
        [
          {
            text: 'Retry',
            onPress: () => {
              setCameraReady(false);
              setShowSlowFallback(false);
              setCameraMountNonce((n) => n + 1);
            },
          },
          { text: 'Use Phone Camera', onPress: handleSystemCameraFallback },
        ]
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
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onShow={() => setModalSettled(true)}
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
                setShowSlowFallback(false);
                setCameraMountNonce((n) => n + 1);
              }}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryBtnText}>Retry Camera</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={handleSystemCameraFallback}
              activeOpacity={0.85}
            >
              <Text style={styles.secondaryBtnText}>Use Phone Camera</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.cameraStage}>
            {modalSettled && facingSynced && !launchingSystemCamera ? (
              <CameraView
                key={`${facing}-${cameraMountNonce}`}
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                active={visible && !previewUri && !launchingSystemCamera}
                mode="picture"
                facing={facing}
                flash={flash}
                animateShutter={false}
                onCameraReady={() => {
                  setCameraReady(true);
                  setShowSlowFallback(false);
                }}
                onMountError={(e) => {
                  setCameraMountError(e?.message || 'Camera failed to start on this device.');
                }}
              />
            ) : null}

            {!cameraReady && (
              <View style={styles.startingOverlay} pointerEvents="box-none">
                <ActivityIndicator size="large" color="#f0750f" />
                <Text style={styles.startingText}>Starting camera...</Text>
                {showSlowFallback && (
                  <TouchableOpacity
                    style={styles.fallbackPillBtn}
                    onPress={handleSystemCameraFallback}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="camera" size={16} color="#ffffff" />
                    <Text style={styles.fallbackPillText}>Use Phone Camera Instead</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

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

              <View style={styles.sideSlot}>
                <TouchableOpacity
                  style={styles.sideBtn}
                  onPress={handleSystemCameraFallback}
                  activeOpacity={0.8}
                  accessibilityLabel="Open phone camera"
                >
                  <Ionicons name="camera-outline" size={22} color="#ffffff" />
                </TouchableOpacity>
                <Text style={styles.sideLabel}>Phone Cam</Text>
              </View>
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
  startingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 90,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    zIndex: 5,
  },
  startingText: {
    color: '#e2e8f0',
    fontSize: 13.5,
    fontWeight: '600',
    marginTop: 12,
  },
  fallbackPillBtn: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: '#f0750f',
  },
  fallbackPillText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '700',
  },
  sideLabel: {
    color: '#cbd5e1',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
  },
});
