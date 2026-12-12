import React from 'react';
import { StyleSheet, View, Text, Platform, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';

interface TripFlowHeaderProps {
  currentStep: 1 | 2 | 3 | 4 | 5 | 6; // 1: Verify, 2: Pickup, 3: Odometer, 4: OTP, 5: On Trip, 6: Drop
  bookingRef?: string;
  statusLabel?: string;
}

export const TripFlowHeader = React.memo(function TripFlowHeader({ currentStep }: TripFlowHeaderProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  // With non-translucent Android status bar, top inset is already accounted for by the OS
  const topPad = Platform.OS === 'android' ? 6 : Math.max(insets.top, 6);

  const steps = [
    { num: 1, label: t('flow.verify', { defaultValue: 'Verify' }), icon: 'shield-checkmark' as const },
    { num: 2, label: t('flow.pickup', { defaultValue: 'Pickup' }), icon: 'location-sharp' as const },
    { num: 3, label: t('flow.odometer', { defaultValue: 'Odometer' }), icon: 'speedometer' as const },
    { num: 4, label: t('flow.otp', { defaultValue: 'OTP' }), icon: 'key' as const },
    { num: 5, label: t('flow.on_trip', { defaultValue: 'On Trip' }), icon: 'car-sport' as const },
    { num: 6, label: t('flow.drop', { defaultValue: 'Drop' }), icon: 'flag' as const },
  ];

  return (
    <View style={[styles.headerContainer, { paddingTop: topPad }]}>
      {/* 5-Step Connected Progress Stepper Bar */}
      <View style={styles.stepperWrapper}>
        {steps.map((step, idx) => {
          const isCompleted = currentStep > step.num;
          const isActive = currentStep === step.num;
          const isPending = currentStep < step.num;

          return (
            <React.Fragment key={step.num}>
              {/* Step Circle & Label */}
              <View style={styles.stepNode}>
                <View
                  style={[
                    styles.stepCircle,
                    isCompleted && styles.circleCompleted,
                    isActive && styles.circleActive,
                    isPending && styles.circlePending,
                  ]}
                >
                  {isCompleted ? (
                    <Ionicons name="checkmark" size={14} color="#ffffff" style={styles.checkIcon} />
                  ) : isActive ? (
                    <Ionicons name={step.icon} size={13} color="#ffffff" />
                  ) : (
                    <Text style={styles.pendingNumText}>{step.num}</Text>
                  )}
                </View>

                <Text
                  style={[
                    styles.stepLabel,
                    isCompleted && styles.labelCompleted,
                    isActive && styles.labelActive,
                    isPending && styles.labelPending,
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit={true}
                  minimumFontScale={0.7}
                  maxFontSizeMultiplier={1.05}
                >
                  {step.label}
                </Text>
              </View>

              {/* Connecting Line between steps */}
              {idx < steps.length - 1 && (
                <View style={styles.lineContainer}>
                  <View
                    style={[
                      styles.line,
                      currentStep > idx + 1 ? styles.lineCompleted : styles.linePending,
                    ]}
                  />
                </View>
              )}
            </React.Fragment>
          );
        })}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  headerContainer: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 4,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 2,
  },
  stepperWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 0,
  },
  stepNode: {
    alignItems: 'center',
    width: 52,
  },
  stepCircle: {
    width: 25,
    height: 25,
    borderRadius: 12.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  circleCompleted: {
    backgroundColor: '#ea580c',
    shadowColor: '#ea580c',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 2,
    elevation: 2,
  },
  circleActive: {
    backgroundColor: '#ea580c',
    borderWidth: 2,
    borderColor: '#ffedd5',
    shadowColor: '#ea580c',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
    elevation: 3,
  },
  circlePending: {
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
  },
  checkIcon: {
    fontWeight: '900',
  },
  pendingNumText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94a3b8',
  },
  stepLabel: {
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: -0.2,
    textAlign: 'center',
    width: 52,
  },
  labelCompleted: {
    color: '#0f172a',
    fontWeight: '800',
  },
  labelActive: {
    color: '#ea580c',
    fontWeight: '900',
  },
  labelPending: {
    color: '#94a3b8',
  },
  lineContainer: {
    flex: 1,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
    paddingHorizontal: 0,
  },
  line: {
    width: '100%',
    height: 2.5,
    borderRadius: 1.5,
  },
  lineCompleted: {
    backgroundColor: '#ea580c',
  },
  linePending: {
    backgroundColor: '#e2e8f0',
  },
});

