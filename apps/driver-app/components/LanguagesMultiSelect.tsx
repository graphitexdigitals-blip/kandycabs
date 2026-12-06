import React, { useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AVAILABLE_LANGUAGES } from '../constants/languages';

interface LanguagesMultiSelectProps {
  selectedLanguages: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}

export function LanguagesMultiSelect({
  selectedLanguages,
  onChange,
  placeholder = 'Search or type a language...',
}: LanguagesMultiSelectProps) {
  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const filteredLanguages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return AVAILABLE_LANGUAGES;
    return AVAILABLE_LANGUAGES.filter(
      (lang) =>
        lang.label.toLowerCase().includes(q) ||
        lang.id.toLowerCase().includes(q) ||
        lang.native.toLowerCase().includes(q)
    );
  }, [query]);

  const trimmedQuery = query.trim();
  const hasExactMatch = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    if (!q) return true;
    return (
      AVAILABLE_LANGUAGES.some(
        (l) => l.id.toLowerCase() === q || l.label.toLowerCase() === q
      ) || selectedLanguages.some((s) => s.toLowerCase() === q)
    );
  }, [trimmedQuery, selectedLanguages]);

  const toggleLanguage = (id: string) => {
    if (selectedLanguages.includes(id)) {
      onChange(selectedLanguages.filter((l) => l !== id));
    } else {
      onChange([...selectedLanguages, id]);
    }
  };

  const addCustomLanguage = () => {
    if (!trimmedQuery) return;
    const formatted =
      trimmedQuery.charAt(0).toUpperCase() + trimmedQuery.slice(1);
    if (!selectedLanguages.some((s) => s.toLowerCase() === formatted.toLowerCase())) {
      onChange([...selectedLanguages, formatted]);
    }
    setQuery('');
    setDropdownOpen(false);
  };

  const getLanguageDisplay = (langId: string) => {
    const found = AVAILABLE_LANGUAGES.find(
      (l) => l.id.toLowerCase() === langId.toLowerCase()
    );
    if (!found) return langId;
    return found.native !== found.label
      ? `${found.label} (${found.native})`
      : found.label;
  };

  return (
    <View style={styles.wrapper}>
      {/* Selected Languages Only */}
      {selectedLanguages.length > 0 ? (
        <View style={styles.selectedRow}>
          {selectedLanguages.map((langId) => (
            <TouchableOpacity
              key={langId}
              style={styles.selectedChip}
              onPress={() => toggleLanguage(langId)}
              activeOpacity={0.75}
            >
              <Ionicons
                name="checkmark-circle"
                size={14}
                color="#ffffff"
                style={{ marginRight: 5 }}
              />
              <Text style={styles.selectedChipText}>
                {getLanguageDisplay(langId)}
              </Text>
              <Ionicons
                name="close"
                size={14}
                color="#cbd5e1"
                style={{ marginLeft: 6 }}
              />
            </TouchableOpacity>
          ))}
        </View>
      ) : (
        <Text style={styles.emptyHint}>No languages selected yet.</Text>
      )}

      {/* Searchable / Writable Dropdown Input */}
      <View style={styles.searchBar}>
        <Ionicons
          name="search-outline"
          size={17}
          color="#64748b"
          style={{ marginRight: 8 }}
        />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={(txt) => {
            setQuery(txt);
            if (!dropdownOpen) setDropdownOpen(true);
          }}
          onFocus={() => setDropdownOpen(true)}
          placeholder={placeholder}
          placeholderTextColor="#94a3b8"
          returnKeyType="done"
          onSubmitEditing={() => {
            if (trimmedQuery && !hasExactMatch) {
              addCustomLanguage();
            }
          }}
        />
        {query.length > 0 && (
          <TouchableOpacity
            onPress={() => setQuery('')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={{ marginRight: 6 }}
          >
            <Ionicons name="close-circle" size={17} color="#94a3b8" />
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={() => setDropdownOpen((o) => !o)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons
            name={dropdownOpen ? 'chevron-up' : 'chevron-down'}
            size={18}
            color="#475569"
          />
        </TouchableOpacity>
      </View>

      {/* Dropdown List */}
      {dropdownOpen && (
        <View style={styles.dropdownBox}>
          <ScrollView
            style={styles.dropdownScroll}
            nestedScrollEnabled={true}
            keyboardShouldPersistTaps="handled"
          >
            {trimmedQuery.length > 0 && !hasExactMatch && (
              <TouchableOpacity
                style={styles.customAddRow}
                onPress={addCustomLanguage}
                activeOpacity={0.75}
              >
                <Ionicons
                  name="add-circle"
                  size={17}
                  color="#2563eb"
                  style={{ marginRight: 8 }}
                />
                <Text style={styles.customAddText}>
                  Add "{trimmedQuery}"
                </Text>
              </TouchableOpacity>
            )}

            {filteredLanguages.length === 0 && hasExactMatch ? (
              <Text style={styles.noResultsText}>No matching languages</Text>
            ) : (
              filteredLanguages.map((lang) => {
                const isSelected = selectedLanguages.includes(lang.id);
                return (
                  <TouchableOpacity
                    key={lang.id}
                    style={[
                      styles.dropdownItem,
                      isSelected && styles.dropdownItemSelected,
                    ]}
                    onPress={() => toggleLanguage(lang.id)}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.dropdownItemText,
                        isSelected && styles.dropdownItemTextSelected,
                      ]}
                    >
                      {lang.label}{' '}
                      {lang.native !== lang.label ? `(${lang.native})` : ''}
                    </Text>
                    <Ionicons
                      name={
                        isSelected ? 'checkmark-circle' : 'add-circle-outline'
                      }
                      size={18}
                      color={isSelected ? '#059669' : '#64748b'}
                    />
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginTop: 8,
  },
  selectedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  selectedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0f172a',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  selectedChipText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '700',
  },
  emptyHint: {
    fontSize: 12,
    color: '#94a3b8',
    marginBottom: 8,
    fontStyle: 'italic',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: '#0f172a',
    fontWeight: '600',
    paddingVertical: 0,
  },
  dropdownBox: {
    marginTop: 6,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    maxHeight: 200,
    overflow: 'hidden',
    elevation: 3,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
  },
  dropdownScroll: {
    maxHeight: 200,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  dropdownItemSelected: {
    backgroundColor: '#f0fdf4',
  },
  dropdownItemText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#1e293b',
  },
  dropdownItemTextSelected: {
    color: '#065f46',
    fontWeight: '700',
  },
  customAddRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: '#eff6ff',
    borderBottomWidth: 1,
    borderBottomColor: '#dbeafe',
  },
  customAddText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#1d4ed8',
  },
  noResultsText: {
    padding: 14,
    textAlign: 'center',
    fontSize: 12.5,
    color: '#94a3b8',
  },
});
