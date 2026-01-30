import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Pressable,
  Image,
  ScrollView,
  Switch,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { io } from 'socket.io-client';

/**
 * Backend URL
 */
const API_URL = Platform.select({
  android: 'http://10.62.98.53:3001',
  ios: 'http://10.91.246.53:3001',
  default: 'http://localhost:3001',
});

// Fonctions API
async function apiGet(path) {
  const res = await fetch(`${API_URL}${path}`);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

async function apiPost(path, body) {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

async function apiPut(path, body) {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

// Fonctions utilitaires
function nowIso() {
  return new Date().toISOString();
}

function normalizeMessage(m) {
  return {
    id: String(m.id),
    text: String(m.text ?? ''),
    createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : nowIso(),
    senderId: String(m.senderId ?? ''),
    senderName: String(m.senderName ?? 'Anonyme'),
  };
}

function initials(name) {
  const n = String(name || '').trim();
  if (!n) return '?';
  const parts = n.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
  return (first + last).toUpperCase().slice(0, 2);
}

function dayKey(iso) {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(
    2,
    '0'
  )}`;
}

function dayLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  
  const startOfToday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const startOfThat = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const diffDays = Math.round((startOfThat - startOfToday) / (24 * 60 * 60 * 1000));

  if (diffDays === 0) return "Aujourd'hui";
  if (diffDays === -1) return 'Hier';
  if (diffDays === -2) return 'Avant-hier';
  
  if (d.getUTCFullYear() === today.getUTCFullYear()) {
    return d.toLocaleDateString('fr-FR', { 
      day: '2-digit', 
      month: 'short'
    });
  } else {
    return d.toLocaleDateString('fr-FR', { 
      day: '2-digit', 
      month: 'short',
      year: 'numeric'
    });
  }
}

function formatMessageTime(iso) {
  const d = new Date(iso);
  return d.toLocaleTimeString('fr-FR', { 
    hour: '2-digit', 
    minute: '2-digit',
    hour12: false
  });
}

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  });
}



// Composant Message
const MessageItem = React.memo(({ item, index, user, mixedData, onLongPressMessage, onPressAvatar }) => {
  if (item.type === 'day') {
    return (
      <View style={styles.daySeparatorWrap}>
        <View style={styles.daySeparatorLine} />
        <Text style={styles.daySeparatorText}>{item.label}</Text>
        <View style={styles.daySeparatorLine} />
      </View>
    );
  }
  const [avatarUri, setAvatarUri] = useState(item.senderAvatar);

  useEffect(() => {
    // Mettre à jour l'avatar quand il change
    setAvatarUri(item.senderAvatar);
  }, [item.senderAvatar]);

  const mine = item.senderName === (user?.displayName ?? '');
  const time = formatMessageTime(item.createdAt);

  const isMine = String(item.senderId) === 'local' || String(item.senderName) === String(user?.displayName ?? '');
  const status = isMine ? item._status : null;
  const statusMark =
    status === 'pending'
      ? '🕐'
      : status === 'sent'
        ? '✓'
        : status === 'delivered'
          ? '✓✓'
          : status === 'read'
            ? '✓✓'
            : '';

  const prevItem = mixedData[index - 1];
  const isPrevMessageSameAuthor = prevItem && !prevItem.type && prevItem.senderName === item.senderName;
  const isPrevMessageSameDay = prevItem && !prevItem.type && dayKey(prevItem.createdAt) === dayKey(item.createdAt);
  
  const showHeader = !(isPrevMessageSameAuthor && isPrevMessageSameDay);

  return (
    <View style={[styles.msgRow, mine ? styles.msgRowMine : styles.msgRowOther]}>
      {!mine && (
        <Pressable 
          style={[styles.avatar, !showHeader && styles.avatarHidden]}
          onPress={() => onPressAvatar(item)}
        >
          {item.senderAvatar ? (
            <Image source={{ uri: item.senderAvatar }} style={styles.avatarImage} />
          ) : (
            <Text style={styles.avatarText}>{initials(item.senderName)}</Text>
          )}
        </Pressable>
      )}

      <Pressable
        onLongPress={() => onLongPressMessage(item)}
        style={({ pressed }) => [
          styles.bubble,
          mine ? styles.bubbleMine : styles.bubbleOther,
          styles.bubbleShadow,
          !showHeader && styles.bubbleCompact,
          pressed && styles.bubblePressed,
        ]}
      >
        {showHeader && (
          <View style={styles.bubbleHeader}>
            <View style={styles.senderRow}>
              <Text style={[styles.sender, mine ? styles.senderMine : styles.senderOther]}>
                {mine ? 'Moi' : item.senderName}
              </Text>
              {!!item._pending && (
                <View style={styles.pendingPill}>
                  <Text style={styles.pendingPillText}>ENVOI…</Text>
                </View>
              )}
            </View>
          </View>
        )}

        <Text style={[styles.msgText, mine ? styles.msgTextMine : styles.msgTextOther]}>
          {item.text}
        </Text>

        <View style={styles.metaRow}>
          <Text style={[styles.meta, mine ? styles.metaMine : styles.metaOther]}>{time}</Text>
          {!!statusMark && (
            <Text
              style={[
                styles.statusMark,
                mine ? styles.statusMarkMine : styles.statusMarkOther,
                status === 'read' && styles.statusRead,
              ]}
            >
              {statusMark}
            </Text>
          )}
        </View>
      </Pressable>
    </View>
  );
}, (prevProps, nextProps) => {
  return (
    prevProps.item.id === nextProps.item.id &&
    prevProps.item._status === nextProps.item._status &&
    prevProps.item._pending === nextProps.item._pending &&
    prevProps.item.text === nextProps.item.text &&
    prevProps.user?.displayName === nextProps.user?.displayName
  );
});

// Composant Modal Profil
const ProfileModal = ({ 
  visible, 
  onClose, 
  profileData, 
  isOwnProfile,
  onUpdateProfile 
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(profileData?.displayName || '');
  const [editBio, setEditBio] = useState(profileData?.bio || '');
  const [editAvatar, setEditAvatar] = useState(profileData?.avatar || '');
  const [isOnline, setIsOnline] = useState(profileData?.isOnline || false);

  // Synchroniser les champs avec les données du profil quand elles changent
  useEffect(() => {
    if (profileData) {
      setEditName(profileData.displayName || '');
      setEditBio(profileData.bio || '');
      setEditAvatar(profileData.avatar || '');
      setIsOnline(profileData.isOnline || false);
    }
  }, [profileData]);
  const [uploading, setUploading] = useState(false);

  const pickImage = async () => {
  // Demander la permission
  const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
  
  if (status !== 'granted') {
    Alert.alert(
      "Permission requise",
      "L'accès à la galerie est nécessaire pour choisir une photo de profil."
    );
    return;
  }

  try {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      exif: false,
    });

    if (!result.canceled && result.assets && result.assets.length > 0) {
      const imageUri = result.assets[0].uri;
      
      // Convertir l'image en base64
      try {
        const base64 = await FileSystem.readAsStringAsync(imageUri, {
          encoding: 'base64',
        });
        // Stocker l'image en base64 avec le format data URL
        setEditAvatar(`data:image/jpeg;base64,${base64}`);
      } catch (error) {
        console.error('Erreur conversion base64:', error);
        // Fallback : utiliser l'URI directe si base64 échoue
        setEditAvatar(imageUri);
      }
    }
  } catch (error) {
    console.error('Erreur lors de la sélection de l\'image:', error);
    Alert.alert('Erreur', 'Impossible de sélectionner l\'image');
  }
};
  const handleSave = async () => {
  if (!editName.trim()) {
    Alert.alert('Erreur', 'Le nom ne peut pas être vide');
    return;
  }

  setUploading(true);
  try {
    const updatedProfile = {
      deviceId: profileData.deviceId,
      displayName: editName.trim(),
      bio: editBio.trim(),
      avatar: editAvatar || profileData?.avatar, // Toujours inclure l'avatar
    };

    console.log('Sauvegarde profil:', updatedProfile); // Debug
    
    await onUpdateProfile(updatedProfile);
    setIsEditing(false);
    
    Alert.alert('Succès', 'Profil mis à jour !');
    
  } catch (error) {
    console.error('Erreur:', error);
    Alert.alert('Erreur', error.message || 'Impossible de mettre à jour le profil');
  } finally {
    setUploading(false);
  }
};

  const handleCancel = () => {
    setEditName(profileData?.displayName || '');
    setEditBio(profileData?.bio || '');
    setEditAvatar(profileData?.avatar || '');
    setIsEditing(false);
  };

  const stats = profileData?.stats || {
    messagesSent: 0,
    roomsJoined: 1,
    joinDate: new Date().toISOString(),
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="formSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.profileModalContainer}>
        <View style={styles.profileHeader}>
          <Pressable onPress={onClose} style={styles.profileCloseButton}>
            <Text style={styles.profileCloseText}>✕</Text>
          </Pressable>
          <Text style={styles.profileTitle}>Profil</Text>
          {isOwnProfile && (
            <Pressable 
              onPress={isEditing ? handleSave : () => setIsEditing(true)}
              style={styles.profileEditButton}
            >
              <Text style={styles.profileEditText}>
                {isEditing ? 'Enregistrer' : 'Modifier'}
              </Text>
            </Pressable>
          )}
        </View>

        <ScrollView style={styles.profileContent}>
          {/* Section Avatar et Nom */}
          <View style={styles.profileSection}>
            <View style={styles.avatarSection}>
              {isEditing ? (
                <Pressable onPress={pickImage} style={styles.avatarEditContainer}>
                  {editAvatar ? (
                    <Image source={{ uri: editAvatar }} style={styles.profileAvatarLarge} />
                  ) : (
                    <View style={[styles.profileAvatarLarge, styles.avatarPlaceholder]}>
                      <Text style={styles.avatarPlaceholderText}>
                        {initials(editName)}
                      </Text>
                    </View>
                  )}
                  <View style={styles.avatarEditOverlay}>
                    <Text style={styles.avatarEditText}>📷</Text>
                  </View>
                </Pressable>
              ) : (
                <View style={styles.avatarContainer}>
                  {profileData?.avatar ? (
                    <Image source={{ uri: profileData.avatar }} style={styles.profileAvatarLarge} />
                  ) : (
                    <View style={[styles.profileAvatarLarge, styles.avatarPlaceholder]}>
                      <Text style={styles.avatarPlaceholderText}>
                        {initials(profileData?.displayName)}
                      </Text>
                    </View>
                  )}
                  <View style={[styles.onlineStatus, profileData?.isOnline && styles.onlineStatusActive]}>
                    <View style={styles.onlineStatusInner} />
                  </View>
                </View>
              )}
              
              {isEditing ? (
                <TextInput
                  value={editName}
                  onChangeText={setEditName}
                  style={styles.profileNameInput}
                  placeholder="Nom d'affichage"
                  maxLength={32}
                />
              ) : (
                <View style={styles.nameSection}>
                  <Text style={styles.profileName}>{profileData?.displayName}</Text>
                  <Text style={styles.profileStatus}>
                    {profileData?.isOnline ? '🟢 En ligne' : '⚫ Hors ligne'}
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* Section Bio */}
          <View style={styles.profileSection}>
            <Text style={styles.sectionTitle}>À propos</Text>
            {isEditing ? (
              <TextInput
                value={editBio}
                onChangeText={setEditBio}
                style={styles.bioInput}
                placeholder="Décrivez-vous en quelques mots..."
                multiline
                numberOfLines={3}
                maxLength={200}
              />
            ) : (
              <Text style={styles.profileBio}>
                {profileData?.bio || 'Aucune biographie pour le moment.'}
              </Text>
            )}
          </View>

          {/* Section Statistiques */}
          <View style={styles.profileSection}>
            <Text style={styles.sectionTitle}>Statistiques</Text>
            <View style={styles.statsGrid}>
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{stats.messagesSent}</Text>
                <Text style={styles.statLabel}>Messages</Text>
              </View>
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{stats.roomsJoined}</Text>
                <Text style={styles.statLabel}>Salons</Text>
              </View>
              <View style={styles.statItem}>
                <Text style={styles.statValue}>
                  {stats.joinDate ? formatDate(stats.joinDate).split(' ')[2] : '2024'}
                </Text>
                <Text style={styles.statLabel}>Membre depuis</Text>
              </View>
            </View>
          </View>

          {/* Section Informations */}
          <View style={styles.profileSection}>
            <Text style={styles.sectionTitle}>Informations</Text>
            <View style={styles.infoList}>
              <View style={styles.infoItem}>
                <Text style={styles.infoLabel}>ID Utilisateur</Text>
                <Text style={styles.infoValue} numberOfLines={1} ellipsizeMode="middle">
                  {profileData?.deviceId?.substring(0, 12)}...
                </Text>
              </View>
              <View style={styles.infoItem}>
                <Text style={styles.infoLabel}>Dernière connexion</Text>
                <Text style={styles.infoValue}>
                  {profileData?.lastSeen ? formatDate(profileData.lastSeen) : 'Aujourd\'hui'}
                </Text>
              </View>
            </View>
          </View>

          {/* Actions supplémentaires */}
          {isOwnProfile && (
            <View style={styles.profileSection}>
              <Text style={styles.sectionTitle}>Paramètres</Text>
              <View style={styles.settingsList}>
                <View style={styles.settingItem}>
                  <Text style={styles.settingLabel}>Notifications</Text>
                  <Switch
                    value={isOnline}
                    onValueChange={setIsOnline}
                    trackColor={{ false: '#374151', true: '#6366f1' }}
                  />
                </View>
                <Pressable style={styles.settingItem}>
                  <Text style={styles.settingLabel}>Changer le mot de passe</Text>
                  <Text style={styles.settingArrow}>›</Text>
                </Pressable>
                <Pressable style={styles.settingItem}>
                  <Text style={styles.settingLabel}>Confidentialité</Text>
                  <Text style={styles.settingArrow}>›</Text>
                </Pressable>
              </View>
            </View>
          )}

          {isEditing && (
            <View style={styles.editActions}>
              <Pressable 
                onPress={handleCancel}
                style={[styles.editButton, styles.cancelButton]}
                disabled={uploading}
              >
                <Text style={styles.cancelButtonText}>Annuler</Text>
              </Pressable>
              <Pressable 
                onPress={handleSave}
                style={[styles.editButton, styles.saveButton]}
                disabled={uploading || !editName.trim()}
              >
                {uploading ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.saveButtonText}>
                    Enregistrer
                  </Text>
                )}
              </Pressable>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
};

// Composant principal
export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState(null);
  const [displayName, setDisplayName] = useState('');
  const [userProfile, setUserProfile] = useState(null);

  const [roomId, setRoomId] = useState('general');
  const [pendingRoomId, setPendingRoomId] = useState('general');
  const roomIdRef = useRef('general');

  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const [replyTo, setReplyTo] = useState(null);
  const [socketStatus, setSocketStatus] = useState('offline');
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [typingUsers, setTypingUsers] = useState([]);
  const [lastSeenMessageId, setLastSeenMessageId] = useState(null);
  const typingTimeoutRef = useRef(null);
  const iAmTypingRef = useRef(false);
  const lastScrollYRef = useRef(0);

  // États pour les profils
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [viewingProfile, setViewingProfile] = useState(null);
  const [profilesCache, setProfilesCache] = useState({});

  const socketRef = useRef(null);
  const listRef = useRef(null);

  const deviceIdRef = useRef(`dev-${Math.random().toString(16).slice(2)}-${Date.now()}`);
  const deviceId = deviceIdRef.current;

  // Charger le profil utilisateur
  const loadUserProfile = async (deviceId) => {
    try {
      console.log('Chargement du profil pour:', deviceId);
      const profile = await apiGet(`/profile/${deviceId}`);
      
      console.log('Profil reçu du serveur:', profile);
      
      // Construire l'URL complète pour l'avatar si c'est un chemin relatif
      if (profile.avatar && !profile.avatar.startsWith('http') && !profile.avatar.startsWith('data:')) {
        profile.avatar = `${API_URL}${profile.avatar}`;
      }
      
      // Ne mettre à jour userProfile que si c'est MON profil
      if (deviceId === user?.deviceId) {
        setUserProfile(profile);
      }
      
      // Toujours mettre en cache
      setProfilesCache(prev => ({
        ...prev,
        [deviceId]: profile
      }));
      
      // Mettre à jour les messages avec le nouvel avatar
      setMessages(prev => prev.map(msg => {
        if (msg.senderId === deviceId && !msg.senderAvatar) {
          return { ...msg, senderAvatar: profile.avatar };
        }
        return msg;
      }));
      
      return profile;
    } catch (error) {
      console.log('Erreur chargement profil:', error?.message);
      return null;
    }
  };

  // Mettre à jour le profil
  const updateUserProfile = async (profileData) => {
  try {
    const dataToSend = {
      deviceId: profileData.deviceId,
      displayName: profileData.displayName,
      bio: profileData.bio,
      avatar: profileData.avatar, // Envoyer en base64 si c'est une nouvelle image
    };

    console.log('📤 ENVOI profil au serveur:', dataToSend.displayName);

    const updated = await apiPut('/profile', dataToSend);
    
    console.log('📥 Réponse du serveur:', updated);
    
    // Mettre à jour le cache avec l'avatar retourné par le serveur
    const updatedProfileData = {
      ...updated,
      stats: updated.stats || userProfile?.stats,
    };
    
    console.log('💾 Profil mis à jour localement:', updatedProfileData.displayName);
    
    setProfilesCache(prev => ({
      ...prev,
      [profileData.deviceId]: updatedProfileData
    }));
    
    // Mettre à jour le profil utilisateur courant
    if (profileData.deviceId === user?.deviceId) {
      console.log('📝 Mise à jour du profil de l\'utilisateur courant');
      setUserProfile(updatedProfileData);
    }
    
    // Mettre à jour les messages avec le nouveau nom et avatar
    setMessages(prev => prev.map(msg => {
      if (msg.senderId === profileData.deviceId || 
          (msg.senderId === 'local' && profileData.deviceId === user?.deviceId)) {
        const updatedMsg = {
          ...msg,
          senderName: profileData.displayName,
        };
        
        // Ajouter l'avatar seulement s'il existe
        if (profileData.avatar) {
          updatedMsg.senderAvatar = profileData.avatar;
        }
        
        return updatedMsg;
      }
      return msg;
    }));
    
    console.log('✅ Profil mis à jour avec succès!');
    return updated;
  } catch (error) {
    console.error('❌ Erreur updateUserProfile:', error);
    throw error;
  }
};

  // Afficher un profil
  const showUserProfile = async (message) => {
    const userId = message.senderId;
    
    try {
      // Toujours recharger le profil depuis le serveur pour avoir les données à jour
      const deviceIdToLoad = userId === 'local' ? user?.deviceId : userId;
      
      console.log('showUserProfile: chargement pour', deviceIdToLoad);
      
      const profile = await loadUserProfile(deviceIdToLoad);
      
      if (!profile) {
        Alert.alert('Erreur', 'Impossible de charger le profil');
        return;
      }
      
      setViewingProfile({
        ...profile,
        deviceId: deviceIdToLoad,
        isOnline: socketStatus === 'online',
        isOwnProfile: userId === 'local' || deviceIdToLoad === user?.deviceId
      });
    } catch (error) {
      console.error('Erreur lors du chargement du profil:', error);
      
      // Fallback : utiliser le cache ou les données locales
      if (userId === 'local' || userId === user?.deviceId) {
        setViewingProfile({
          ...userProfile,
          deviceId: user?.deviceId,
          isOnline: socketStatus === 'online',
          isOwnProfile: true
        });
      } else {
        let profile = profilesCache[userId];
        if (profile) {
          setViewingProfile({
            ...profile,
            deviceId: userId,
            isOnline: socketStatus === 'online',
            isOwnProfile: false
          });
        } else {
          Alert.alert('Erreur', 'Impossible de charger le profil');
          return;
        }
      }
    }
    
    setShowProfileModal(true);
  };

  useEffect(() => {
    apiGet('/health')
      .catch(() => {
        Alert.alert(
          'Backend indisponible',
          `Impossible de joindre ${API_URL}. Démarre le serveur Node (server/index.js) et vérifie l'IP.`
        );
      })
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);

  useEffect(() => {
    if (!user) return;

    if (!socketRef.current) {
      const s = io(API_URL, {
        transports: ['websocket'],
        autoConnect: true,
      });

      s.on('connect', () => {
        setSocketStatus('online');
        // Mettre à jour le statut en ligne dans le profil
        if (userProfile) {
          setUserProfile(prev => ({ ...prev, isOnline: true }));
        }
      });
      
      s.on('disconnect', () => {
        setSocketStatus('offline');
        // Mettre à jour le statut hors ligne dans le profil
        if (userProfile) {
          setUserProfile(prev => ({ ...prev, isOnline: false }));
        }
      });
      
      s.on('connect_error', () => {});

      s.on('new_message', (payload) => {
        const room = String(payload?.room || '').toLowerCase();
        if (room !== String(roomIdRef.current).toLowerCase()) return;

        const msg = normalizeMessage(payload.message);
        
        // Ajouter l'avatar si disponible dans le cache
        if (profilesCache[msg.senderId]) {
          msg.senderAvatar = profilesCache[msg.senderId].avatar;
        } else {
          // Si l'avatar n'est pas en cache, charger le profil de l'utilisateur
          loadUserProfile(msg.senderId).then(profile => {
            if (profile) {
              setMessages(prev => prev.map(m => {
                if (m.id === msg.id && !m.senderAvatar) {
                  return { ...m, senderAvatar: profile.avatar };
                }
                return m;
              }));
            }
          }).catch(() => {
            // Ignorer les erreurs de chargement
          });
        }
        
        setMessages((prev) => {
          if (prev.some((p) => String(p._serverId || p.id) === msg.id)) return prev;
          return [...prev, msg];
        });
      });

      s.on('typing', (payload) => {
        const room = String(payload?.room || '').toLowerCase();
        if (room !== String(roomIdRef.current).toLowerCase()) return;

        const name = String(payload?.displayName || '');
        const isTyping = !!payload?.isTyping;
        if (!name || name === (user?.displayName ?? '')) return;

        setTypingUsers((prev) => {
          const exists = prev.includes(name);
          if (isTyping && !exists) return [name, ...prev].slice(0, 3);
          if (!isTyping && exists) return prev.filter((n) => n !== name);
          return prev;
        });
      });

      s.emit('identify', { 
        deviceId,
        displayName: user.displayName 
      });

      s.on('message_saved', (payload) => {
        const room = String(payload?.room || '').toLowerCase();
        if (room !== String(roomIdRef.current).toLowerCase()) return;
        const messageId = String(payload?.messageId ?? '');
        const clientMessageId = payload?.clientMessageId ? String(payload.clientMessageId) : null;
        if (!messageId) return;

        setMessages((prev) =>
          prev.map((m) => {
            const matchByClient = clientMessageId && m._localTempId === clientMessageId;
            const matchByServer = m._serverId === messageId;
            if (!matchByClient && !matchByServer) return m;
            return { ...m, _serverId: messageId, _status: 'sent', _pending: false };
          })
        );
      });

      s.on('message_delivered', (payload) => {
        const room = String(payload?.room || '').toLowerCase();
        if (room !== String(roomIdRef.current).toLowerCase()) return;
        const messageId = String(payload?.messageId ?? '');
        if (!messageId) return;

        setMessages((prev) =>
          prev.map((m) => (String(m._serverId || m.id) === messageId ? { ...m, _status: 'delivered' } : m))
        );
      });

      s.on('message_read', (payload) => {
        const room = String(payload?.room || '').toLowerCase();
        if (room !== String(roomIdRef.current).toLowerCase()) return;
        const messageId = String(payload?.messageId ?? '');
        if (!messageId) return;

        setMessages((prev) =>
          prev.map((m) => (String(m._serverId || m.id) === messageId ? { ...m, _status: 'read' } : m))
        );
      });

      // Événement pour les mises à jour de profil
      s.on('profile_updated', (payload) => {
        console.log('🎯 EVENT profile_updated reçu!', payload);
        const updatedProfile = payload.profile;
        
        console.log('🔄 Profile updated event reçu:', updatedProfile.displayName);
        
        // Construire l'URL complète pour l'avatar si c'est un chemin relatif
        if (updatedProfile.avatar && !updatedProfile.avatar.startsWith('http') && !updatedProfile.avatar.startsWith('data:')) {
          updatedProfile.avatar = `${API_URL}${updatedProfile.avatar}`;
        }
        
        // Mettre à jour le cache des profils
        setProfilesCache(prev => {
          const updated = {
            ...prev,
            [updatedProfile.deviceId]: updatedProfile
          };
          console.log('✅ Cache profils mis à jour');
          return updated;
        });
        
        // Mettre à jour les messages avec le nouveau profil
        setMessages(prev => {
          const updated = prev.map(msg => {
            if (msg.senderId === updatedProfile.deviceId) {
              console.log('✅ Message de', updatedProfile.displayName, 'mis à jour');
              return {
                ...msg,
                senderName: updatedProfile.displayName,
                senderAvatar: updatedProfile.avatar
              };
            }
            return msg;
          });
          return updated;
        });
        
        // Mettre à jour mon profil si c'est le mien
        if (updatedProfile.deviceId === user?.deviceId) {
          console.log('✅ Mon profil mis à jour');
          setUserProfile(prev => {
            if (!prev) return updatedProfile;
            return {
              ...prev,
              ...updatedProfile,
              avatar: updatedProfile.avatar,
              displayName: updatedProfile.displayName,
              bio: updatedProfile.bio
            };
          });
        }
        
        // Mettre à jour le profil en cours de visualisation si c'est celui qui est modifié
        setViewingProfile(prev => {
          if (prev && prev.deviceId === updatedProfile.deviceId) {
            console.log('✅ Profil en cours de visualisation mis à jour');
            return {
              ...prev,
              ...updatedProfile,
              deviceId: updatedProfile.deviceId,
              avatar: updatedProfile.avatar,
              displayName: updatedProfile.displayName,
              bio: updatedProfile.bio
            };
          }
          return prev;
        });
      });

      socketRef.current = s;
    }

    socketRef.current.emit('join', { room: roomId });

    return () => {
      socketRef.current?.emit('leave', { room: roomId });
    };
  }, [user, roomId]);

  useEffect(() => {
    if (!user) return;

    setTypingUsers([]);
    iAmTypingRef.current = false;
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }

    setLoadingMessages(true);
    apiGet(`/messages?room=${encodeURIComponent(roomId)}&limit=50`)
      .then((data) => {
        const mapped = (data.messages || []).map(msg => {
          const normalized = normalizeMessage(msg);
          // Ajouter l'avatar depuis le cache si disponible
          if (profilesCache[normalized.senderId]) {
            normalized.senderAvatar = profilesCache[normalized.senderId].avatar;
          }
          return normalized;
        });
        
        const sorted = mapped.sort((a, b) => 
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );
        setMessages(sorted);
        
        // Charger les profils des auteurs qui n'ont pas d'avatar
        const senderIdsToLoad = sorted
          .filter(msg => !msg.senderAvatar && msg.senderId !== 'local')
          .map(msg => msg.senderId);
        
        const uniqueSenderIds = [...new Set(senderIdsToLoad)];
        
        // Charger TOUS les profils manquants en parallèle
        Promise.all(
          uniqueSenderIds.map(senderId => 
            loadUserProfile(senderId).catch(() => null)
          )
        ).then(() => {
          console.log('Tous les profils des auteurs ont été chargés');
        });
      })
      .catch((e) => {
        Alert.alert('Erreur API', e?.message ?? String(e));
      })
      .finally(() => setLoadingMessages(false));
  }, [user, roomId]);

  const canSend = useMemo(() => {
    return !!user && input.trim().length > 0 && !sending;
  }, [user, input, sending]);

  const mixedData = useMemo(() => {
    const out = [];
    let lastDay = null;

    for (const m of messages) {
      const k = dayKey(m.createdAt);
      if (k !== lastDay) {
        out.push({ 
          type: 'day', 
          id: `day-${k}`, 
          label: dayLabel(m.createdAt), 
          createdAt: m.createdAt 
        });
        lastDay = k;
      }
      out.push(m);
    }

    return out;
  }, [messages]);

  const connectionLabel = socketStatus === 'online' ? 'En ligne' : 'Hors ligne';

  const typingLine = useMemo(() => {
    if (!typingUsers.length) return '';
    if (typingUsers.length === 1) return `${typingUsers[0]} est en train d'écrire…`;
    if (typingUsers.length === 2) return `${typingUsers[0]} et ${typingUsers[1]} écrivent…`;
    return `${typingUsers[0]}, ${typingUsers[1]} et d'autres écrivent…`;
  }, [typingUsers]);

  useEffect(() => {
    if (!user || !socketRef.current || !lastSeenMessageId) return;

    socketRef.current.emit('read', {
      room: roomIdRef.current,
      messageId: lastSeenMessageId,
      fromDeviceId: deviceId,
    });
  }, [user, lastSeenMessageId, deviceId]);

  async function handleLogin() {
    try {
      const name = displayName.trim() || 'Anonyme';
      const data = await apiPost('/login', { deviceId, displayName: name });
      const userData = { deviceId, displayName: data?.user?.displayName ?? name };
      setUser(userData);
      
      // Charger le profil utilisateur
      const profile = await loadUserProfile(deviceId);
      if (!profile) {
        // Créer un profil par défaut
        const defaultProfile = {
          deviceId,
          displayName: name,
          bio: '',
          avatar: '',
          isOnline: true,
          stats: {
            messagesSent: 0,
            roomsJoined: 1,
            joinDate: new Date().toISOString()
          }
        };
        setUserProfile(defaultProfile);
        setProfilesCache(prev => ({
          ...prev,
          [deviceId]: defaultProfile
        }));
      }
    } catch (e) {
      Alert.alert('Connexion impossible', e?.message ?? String(e));
    }
  }

  async function handleSwitchRoom() {
    const next = pendingRoomId.trim().toLowerCase();
    if (!next) return;
    setInput('');
    setRoomId(next);
  }

  async function handleSend() {
    if (!user) return;
    const text = input.trim();
    if (!text) return;

    const replyPrefix = replyTo
      ? `↩︎ ${replyTo.senderName}: ${String(replyTo.text || '').slice(0, 140)}\n\n`
      : '';
    const finalText = `${replyPrefix}${text}`;

    const tempId = addLocalPendingMessage(roomId, finalText);

    setSending(true);
    try {
      const res = await apiPost('/messages', {
        room: roomId,
        deviceId: user.deviceId,
        displayName: user.displayName,
        text: finalText,
        clientMessageId: tempId,
      });
      setInput('');
      setReplyTo(null);
      replacePending(tempId, res?.message);
      
      // Mettre à jour les statistiques du profil
      if (userProfile) {
        const updatedStats = {
          ...userProfile.stats,
          messagesSent: (userProfile.stats.messagesSent || 0) + 1
        };
        setUserProfile(prev => ({ ...prev, stats: updatedStats }));
      }
    } catch (e) {
      removePending(tempId);
      Alert.alert('Envoi impossible', e?.message ?? String(e));
    } finally {
      setSending(false);
    }
  }

  function onLongPressMessage(item) {
    Alert.alert('Message', 'Actions', [
      {
        text: 'Copier',
        onPress: async () => {
          try {
            await Clipboard.setStringAsync(String(item.text || ''));
          } catch {
            // ignore
          }
        },
      },
      {
        text: 'Voir le profil',
        onPress: () => showUserProfile(item),
      },
      {
        text: 'Répondre',
        onPress: () => setReplyTo({ id: item.id, senderName: item.senderName, text: item.text }),
      },
      { text: 'Annuler', style: 'cancel' },
    ]);
  }

  function addLocalPendingMessage(room, text) {
    const tempId = `local-${Date.now()}-${Math.random().toString(36).substring(2, 15)}`;
    const msg = {
      id: tempId,
      text,
      createdAt: nowIso(),
      senderId: 'local',
      senderName: user?.displayName ?? 'Moi',
      senderAvatar: userProfile?.avatar,
      _pending: true,
      _status: 'pending',
      _localTempId: tempId,
    };

    setMessages(prev => [...prev, msg]);

    setTimeout(() => {
      listRef.current?.scrollToEnd?.({ animated: true });
    }, 100);

    return tempId;
  }

  function replacePending(tempId, serverMsg) {
    const normalized = normalizeMessage(serverMsg);
    setMessages((prev) => {
      const updated = prev.map((m) => {
        if (m._localTempId === tempId) {
          return {
            ...m,
            _pending: false,
            _serverId: normalized.id,
            _status: 'sent',
          };
        }
        return m;
      });
      
      const seen = new Set();
      return updated.filter((m) => {
        const id = m._serverId || m.id;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
    });
  }

  function removePending(tempId) {
    setMessages((prev) => prev.filter((m) => m._localTempId !== tempId));
  }

  const renderItem = ({ item, index }) => (
    <MessageItem 
      item={item} 
      index={index} 
      user={user} 
      mixedData={mixedData}
      onLongPressMessage={onLongPressMessage}
      onPressAvatar={() => showUserProfile(item)}
    />
  );

  // Écran de chargement
  if (booting) {
    return (
      <SafeAreaView style={styles.centerScreen}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#6366f1" />
          <Text style={styles.loadingText}>Initialisation…</Text>
          <Text style={styles.loadingSubtext}>API: {API_URL}</Text>
        </View>
      </SafeAreaView>
    );
  }

  // Écran de connexion
  if (!user) {
    return (
      <SafeAreaView style={styles.loginContainer}>
        <StatusBar style="light" />
        <View style={styles.loginContent}>
          <View style={styles.loginHeader}>
            <Text style={styles.loginTitle}>Messagerie</Text>
            <Text style={styles.loginSubtitle}>MySQL + Socket.IO</Text>
            <View style={styles.apiBadge}>
              <Text style={styles.apiBadgeText}>API: {API_URL}</Text>
            </View>
          </View>

          <View style={styles.loginCard}>
            <Text style={styles.loginLabel}>Ton pseudo</Text>
            <TextInput
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Ex: Djama"
              placeholderTextColor="rgba(255,255,255,0.4)"
              style={styles.loginInput}
              autoCapitalize="words"
              returnKeyType="done"
            />

            <Pressable
              style={({ pressed }) => [styles.loginButton, pressed && styles.buttonPressed]}
              onPress={handleLogin}
            >
              <Text style={styles.loginButtonText}>Se connecter</Text>
            </Pressable>

            <Text style={styles.loginHint}>
              Démarre aussi le serveur Node dans ./server (Express + Socket.IO) connecté à MySQL.
            </Text>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  // Écran principal
  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />

      {/* Header avec bouton profil */}
      <View style={styles.header}>
        <View style={styles.headerContent}>
          <Pressable 
            style={styles.profileButton}
            onPress={() => showUserProfile({
              senderId: user.deviceId,
              senderName: user.displayName
            })}
          >
            {userProfile?.avatar ? (
              <Image source={{ uri: userProfile.avatar }} style={styles.headerAvatar} />
            ) : (
              <View style={styles.headerAvatarPlaceholder}>
                <Text style={styles.headerAvatarText}>
                  {initials(user.displayName)}
                </Text>
              </View>
            )}
            <View style={[styles.headerStatus, socketStatus === 'online' && styles.headerStatusOnline]} />
          </Pressable>

          <View style={styles.headerInfo}>
            <Text style={styles.roomName}>#{roomId}</Text>
            <View style={styles.userInfo}>
              <Text style={styles.userStatus}>
                {connectionLabel} • {user.displayName}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* Sélecteur de salon */}
      <View style={styles.roomSelector}>
        <TextInput
          value={pendingRoomId}
          onChangeText={setPendingRoomId}
          placeholder="Rejoindre un salon..."
          placeholderTextColor="rgba(255,255,255,0.4)"
          style={styles.roomInput}
          autoCapitalize="none"
          returnKeyType="go"
          onSubmitEditing={handleSwitchRoom}
        />
        <Pressable
          style={({ pressed }) => [styles.joinButton, pressed && styles.buttonPressed]}
          onPress={handleSwitchRoom}
        >
          <Text style={styles.joinButtonText}>Rejoindre</Text>
        </Pressable>
      </View>

      {/* Liste des messages */}
      <View style={styles.messagesContainer}>
        {loadingMessages ? (
          <View style={styles.loadingMessages}>
            <ActivityIndicator color="#6366f1" />
            <Text style={styles.loadingMessagesText}>Chargement des messages…</Text>
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <FlatList
              ref={listRef}
              data={mixedData}
              keyExtractor={(m, index) => {
                if (m.type === 'day') return `day-${m.id}`;
                if (m._localTempId) return `local-${m._localTempId}`;
                if (m._serverId) return `server-${m._serverId}`;
                if (m.id) return `msg-${m.id}`;
                return `fallback-${index}-${Date.now()}`;
              }}
              renderItem={renderItem}
              contentContainerStyle={styles.messagesList}
              initialNumToRender={20}
              maxToRenderPerBatch={10}
              windowSize={21}
              removeClippedSubviews={Platform.OS === 'android'}
              updateCellsBatchingPeriod={50}
              onScroll={(e) => {
                const y = e.nativeEvent.contentOffset.y;
                lastScrollYRef.current = y;
                const contentHeight = e.nativeEvent.contentSize.height;
                const layoutHeight = e.nativeEvent.layoutMeasurement.height;
                
                const distanceFromBottom = contentHeight - y - layoutHeight;
                setShowJumpToLatest(distanceFromBottom > 400);

                if (distanceFromBottom < 40) {
                  const lastMsg = [...messages].pop();
                  const lastServerId = lastMsg ? String(lastMsg._serverId || lastMsg.id) : null;
                  if (lastServerId && lastServerId !== lastSeenMessageId) {
                    setLastSeenMessageId(lastServerId);
                  }
                }
              }}
              scrollEventThrottle={16}
              onContentSizeChange={() => {
                if (messages.length > 0 && !loadingMessages) {
                  setTimeout(() => {
                    listRef.current?.scrollToEnd?.({ animated: false });
                  }, 100);
                }
              }}
            />

            {showJumpToLatest && (
              <Pressable
                style={({ pressed }) => [styles.scrollToBottomButton, pressed && styles.buttonPressed]}
                onPress={() => listRef.current?.scrollToEnd?.({ animated: true })}
              >
                <Text style={styles.scrollToBottomIcon}>↓</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

      {/* Composeur de message */}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 80 : 0}
      >
        <View style={styles.composerContainer}>
          {!!typingLine && (
            <View style={styles.typingIndicator}>
              <Text style={styles.typingText}>{typingLine}</Text>
            </View>
          )}

          {replyTo && (
            <View style={styles.replyIndicator}>
              <View style={styles.replyContent}>
                <Text style={styles.replyLabel}>Réponse à {replyTo.senderName}</Text>
                <Text style={styles.replyPreview} numberOfLines={1}>
                  {String(replyTo.text || '')}
                </Text>
              </View>
              <Pressable style={styles.replyCancel} onPress={() => setReplyTo(null)}>
                <Text style={styles.replyCancelIcon}>×</Text>
              </Pressable>
            </View>
          )}

          <View style={styles.composer}>
            <TextInput
              value={input}
              onChangeText={(t) => {
                setInput(t);
                if (!user || !socketRef.current) return;

                if (!iAmTypingRef.current) {
                  iAmTypingRef.current = true;
                  socketRef.current.emit('typing', {
                    room: roomIdRef.current,
                    displayName: user.displayName,
                    isTyping: true,
                  });
                }

                if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
                typingTimeoutRef.current = setTimeout(() => {
                  iAmTypingRef.current = false;
                  socketRef.current?.emit('typing', {
                    room: roomIdRef.current,
                    displayName: user.displayName,
                    isTyping: false,
                  });
                }, 1200);
              }}
              placeholder="Écrire un message…"
              placeholderTextColor="rgba(255,255,255,0.4)"
              style={styles.messageInput}
              multiline
            />
            <Pressable
              style={({ pressed }) => [
                styles.sendButton,
                !canSend && styles.sendButtonDisabled,
                pressed && canSend && styles.buttonPressed,
              ]}
              onPress={handleSend}
              disabled={!canSend}
            >
              <Text style={styles.sendButtonIcon}>{sending ? '…' : '➤'}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Modal de profil */}
      <ProfileModal
        visible={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        profileData={viewingProfile}
        isOwnProfile={viewingProfile?.isOwnProfile}
        onUpdateProfile={updateUserProfile}
      />
    </SafeAreaView>
  );
}

// Styles complets
const styles = StyleSheet.create({
  // Global
  container: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  
  // Loading screen
  centerScreen: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  loadingText: {
    color: '#e2e8f0',
    fontSize: 18,
    fontWeight: '600',
    marginTop: 20,
  },
  loadingSubtext: {
    color: '#94a3b8',
    fontSize: 12,
    marginTop: 8,
  },
  
  // Login screen
  loginContainer: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  loginContent: {
    flex: 1,
    padding: 20,
  },
  loginHeader: {
    alignItems: 'center',
    marginTop: 40,
    marginBottom: 40,
  },
  loginTitle: {
    color: '#ffffff',
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: 8,
  },
  loginSubtitle: {
    color: '#94a3b8',
    fontSize: 16,
    marginBottom: 20,
  },
  apiBadge: {
    backgroundColor: 'rgba(99, 102, 241, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.3)',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  apiBadgeText: {
    color: '#c7d2fe',
    fontSize: 12,
    fontWeight: '600',
  },
  loginCard: {
    backgroundColor: '#1e293b',
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  loginLabel: {
    color: '#e2e8f0',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12,
  },
  loginInput: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    color: '#ffffff',
    fontSize: 16,
    marginBottom: 20,
  },
  loginButton: {
    backgroundColor: '#6366f1',
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  loginButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  loginHint: {
    color: '#94a3b8',
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  
  // Header avec profil
  header: {
    backgroundColor: '#1e293b',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  profileButton: {
    position: 'relative',
    marginRight: 12,
  },
  headerAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  headerAvatarPlaceholder: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAvatarText: {
    color: '#c7d2fe',
    fontSize: 14,
    fontWeight: '900',
  },
  headerStatus: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#94a3b8',
    borderWidth: 2,
    borderColor: '#1e293b',
  },
  headerStatusOnline: {
    backgroundColor: '#10b981',
  },
  headerInfo: {
    flex: 1,
  },
  roomName: {
    color: '#ffffff',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  userInfo: {
    marginTop: 4,
  },
  userStatus: {
    color: '#94a3b8',
    fontSize: 13,
  },
  
  // Room selector
  roomSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#1e293b',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  roomInput: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: '#ffffff',
    fontSize: 15,
    marginRight: 12,
  },
  joinButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  joinButtonText: {
    color: '#e2e8f0',
    fontSize: 15,
    fontWeight: '700',
  },
  
  // Messages
  messagesContainer: {
    flex: 1,
  },
  loadingMessages: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingMessagesText: {
    color: '#94a3b8',
    marginTop: 12,
  },
  messagesList: {
    paddingVertical: 16,
    paddingHorizontal: 12,
  },
  
  // Day separator
  daySeparatorWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 16,
    paddingHorizontal: 8,
  },
  daySeparatorLine: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  daySeparatorText: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '700',
    marginHorizontal: 12,
    letterSpacing: 0.5,
  },
  
  // Message items
  msgRow: {
    flexDirection: 'row',
    marginBottom: 12,
    paddingHorizontal: 8,
  },
  msgRowMine: {
    justifyContent: 'flex-end',
  },
  msgRowOther: {
    justifyContent: 'flex-start',
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    marginRight: 8,
    marginBottom: 4,
    overflow: 'hidden',
  },
  avatarImage: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  avatarHidden: {
    opacity: 0,
  },
  avatarText: {
    color: '#c7d2fe',
    fontSize: 12,
    fontWeight: '900',
  },
  bubble: {
    maxWidth: '80%',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
  },
  bubbleShadow: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  bubblePressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  bubbleCompact: {
    paddingTop: 10,
  },
  bubbleMine: {
    backgroundColor: 'rgba(99, 102, 241, 0.15)',
    borderColor: 'rgba(99, 102, 241, 0.3)',
  },
  bubbleOther: {
    backgroundColor: '#1e293b',
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  bubbleHeader: {
    marginBottom: 6,
  },
  senderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sender: {
    fontSize: 13,
    fontWeight: '800',
  },
  senderMine: {
    color: '#c7d2fe',
  },
  senderOther: {
    color: '#e2e8f0',
  },
  pendingPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pendingPillText: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  msgText: {
    fontSize: 16,
    lineHeight: 22,
  },
  msgTextMine: {
    color: '#ffffff',
  },
  msgTextOther: {
    color: '#f1f5f9',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginTop: 8,
    gap: 8,
  },
  meta: {
    fontSize: 11,
  },
  metaMine: {
    color: 'rgba(199, 210, 254, 0.9)',
  },
  metaOther: {
    color: 'rgba(148, 163, 184, 0.9)',
  },
  statusMark: {
    fontSize: 11,
    fontWeight: '900',
  },
  statusMarkMine: {
    color: 'rgba(199, 210, 254, 0.9)',
  },
  statusMarkOther: {
    color: 'rgba(148, 163, 184, 0.9)',
  },
  statusRead: {
    color: '#10b981',
  },
  
  // Scroll to bottom button
  scrollToBottomButton: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#6366f1',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  scrollToBottomIcon: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '900',
  },
  
  // Composer area
  composerContainer: {
    backgroundColor: '#1e293b',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 16,
    paddingBottom: Platform.OS === 'ios' ? 20 : 16,
  },
  typingIndicator: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  typingText: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '600',
  },
  replyIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(99, 102, 241, 0.1)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.2)',
  },
  replyContent: {
    flex: 1,
  },
  replyLabel: {
    color: '#c7d2fe',
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 2,
  },
  replyPreview: {
    color: 'rgba(199, 210, 254, 0.8)',
    fontSize: 12,
  },
  replyCancel: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  replyCancelIcon: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '900',
    marginTop: -2,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  messageInput: {
    flex: 1,
    color: '#ffffff',
    fontSize: 16,
    maxHeight: 120,
    marginRight: 12,
  },
  sendButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#6366f1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.5,
  },
  sendButtonIcon: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '900',
  },
  
  // Profile Modal Styles
  profileModalContainer: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  profileCloseButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileCloseText: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '300',
  },
  profileTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
  },
  profileEditButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: 'rgba(99, 102, 241, 0.15)',
    borderRadius: 12,
  },
  profileEditText: {
    color: '#c7d2fe',
    fontSize: 14,
    fontWeight: '600',
  },
  profileContent: {
    flex: 1,
  },
  profileSection: {
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.05)',
  },
  avatarSection: {
    alignItems: 'center',
  },
  avatarEditContainer: {
    position: 'relative',
  },
  avatarContainer: {
    position: 'relative',
  },
  profileAvatarLarge: {
    width: 100,
    height: 100,
    borderRadius: 50,
    marginBottom: 16,
  },
  avatarPlaceholder: {
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPlaceholderText: {
    color: '#c7d2fe',
    fontSize: 36,
    fontWeight: '900',
  },
  avatarEditOverlay: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#6366f1',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#1e293b',
  },
  avatarEditText: {
    color: '#ffffff',
    fontSize: 18,
  },
  onlineStatus: {
    position: 'absolute',
    bottom: 12,
    right: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#1e293b',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#1e293b',
  },
  onlineStatusInner: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#94a3b8',
  },
  onlineStatusActive: {
    backgroundColor: '#10b981',
  },
  onlineStatusActiveInner: {
    backgroundColor: '#10b981',
  },
  nameSection: {
    alignItems: 'center',
  },
  profileName: {
    color: '#ffffff',
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 4,
  },
  profileNameInput: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
    width: '80%',
    marginTop: 8,
  },
  profileStatus: {
    color: '#94a3b8',
    fontSize: 14,
  },
  sectionTitle: {
    color: '#e2e8f0',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 16,
  },
  bioInput: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: '#ffffff',
    fontSize: 14,
    textAlignVertical: 'top',
    minHeight: 100,
  },
  profileBio: {
    color: '#cbd5e1',
    fontSize: 14,
    lineHeight: 20,
  },
  statsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 8,
  },
  statItem: {
    alignItems: 'center',
  },
  statValue: {
    color: '#6366f1',
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 4,
  },
  statLabel: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '600',
  },
  infoList: {
    backgroundColor: 'rgba(255, 255, 255, 0.02)',
    borderRadius: 12,
    overflow: 'hidden',
  },
  infoItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.05)',
  },
  infoItemLast: {
    borderBottomWidth: 0,
  },
  infoLabel: {
    color: '#94a3b8',
    fontSize: 14,
  },
  infoValue: {
    color: '#e2e8f0',
    fontSize: 14,
    fontWeight: '500',
    maxWidth: '60%',
  },
  settingsList: {
    backgroundColor: 'rgba(255, 255, 255, 0.02)',
    borderRadius: 12,
    overflow: 'hidden',
  },
  settingItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.05)',
  },
  settingLabel: {
    color: '#e2e8f0',
    fontSize: 15,
  },
  settingArrow: {
    color: '#94a3b8',
    fontSize: 20,
    fontWeight: '300',
  },
  editActions: {
    flexDirection: 'row',
    padding: 20,
    gap: 12,
  },
  editButton: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  saveButton: {
    backgroundColor: '#6366f1',
  },
  cancelButtonText: {
    color: '#94a3b8',
    fontSize: 16,
    fontWeight: '600',
  },
  saveButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  
  // Shared
  buttonPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
});