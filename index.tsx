
import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactDOM from 'react-dom/client';

// --- CONFIGURATION ---
const JSONBLOB_CONFIG = {
    // IMPORTANT: Create a new blob on jsonblob.com and paste the ID here.
    // The blob must be publicly readable and writable.
    blobId: '1403945418873823232'
};
const API_URL_BASE = 'https://jsonblob.com/api/jsonBlob/';
const POLLING_INTERVAL = 5000; // 5 seconds

// --- GAME CONSTANTS ---
const SYMBOLS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const GRID_SIZE = 3;
const INITIAL_BALANCE = 0;
const MAX_PLAYERS = 5;
const JACKPOT_CONTRIBUTION_RATE = 0.01; // 1% of each bet goes to the jackpot
const BIG_WIN_MULTIPLIER = 10;
const MEGA_WIN_MULTIPLIER = 25;
const INITIAL_JACKPOT = 500;

// --- DATA STRUCTURES ---
interface ChatMessage {
    sender: 'player' | 'agent';
    text: string;
    timestamp: number;
}

interface GeneralChatMessage {
  sender: string; // 'Agent', Player ID, or Guest Nickname
  text: string;
  timestamp: number;
}

interface PlayerData {
    id: string;
    balance: number;
    totalWinnings: number;
    winningsTimestamp: number | null;
    pendingWithdrawalAmount: number;
    isActive: boolean;
    passcode: string | null;
    winProbability: number;
    messages: ChatMessage[];
    hasUnreadAgentMessages: boolean;
    hasUnreadPlayerMessages: boolean;
    totalBetsSoFar: number;
    totalWinningsSoFar: number;
}

interface PlayersState {
    [playerId: string]: PlayerData;
}

interface PendingRequest {
    playerId: string;
    ref: string;
}

interface PasscodeResetRequest {
    playerId: string;
    mobileNumber: string;
    newPasscode?: string;
}

interface WithdrawalRequest {
    playerId: string;
    amount: number;
    gcashNumber: string;
    timestamp: string;
    status: 'pending' | 'paid' | 'rejected';
}

interface GameState {
    players: PlayersState;
    progressiveJackpot: number;
    pendingFundRequests: PendingRequest[];
    withdrawalRequests: WithdrawalRequest[];
    passcodeResetRequests: PasscodeResetRequest[];
    generalChat: GeneralChatMessage[];
    jackpotWinProbability: number;
    isAiModeActive: boolean;
    lastJackpotWinner: string | null;
    lastJackpotAmount: number | null;
    lobbyAnnouncement: string | null;
}

interface Toast {
    id: number;
    message: string;
    type: 'success' | 'error' | 'info' | 'jackpot';
}


// --- INITIAL STATE ---
const getInitialGameState = (): GameState => {
    const players: PlayersState = {};
    for (let i = 1; i <= MAX_PLAYERS; i++) {
        const playerId = `Player ${i}`;
        players[playerId] = {
            id: playerId,
            balance: INITIAL_BALANCE,
            totalWinnings: 0,
            winningsTimestamp: null,
            pendingWithdrawalAmount: 0,
            isActive: false,
            passcode: null,
            winProbability: 0.1, // Default 10% win chance
            messages: [],
            hasUnreadAgentMessages: false,
            hasUnreadPlayerMessages: false,
            totalBetsSoFar: 0,
            totalWinningsSoFar: 0,
        };
    }
    return {
        players,
        progressiveJackpot: INITIAL_JACKPOT,
        pendingFundRequests: [],
        withdrawalRequests: [],
        passcodeResetRequests: [],
        generalChat: [],
        jackpotWinProbability: 0.05, // Default 5% global jackpot chance
        isAiModeActive: false,
        lastJackpotWinner: null,
        lastJackpotAmount: null,
        lobbyAnnouncement: null,
    };
};

// Sanitizes a state object to ensure it conforms to the latest schema.
const sanitizeState = (state: any): GameState => {
    // If state is not an object, start from scratch.
    if (!state || typeof state !== 'object') {
        return getInitialGameState();
    }

    const defaultState = getInitialGameState();

    // Ensure all top-level properties exist, using defaults if necessary.
    const sanitizedState: GameState = {
        players: state.players || defaultState.players,
        progressiveJackpot: state.progressiveJackpot ?? defaultState.progressiveJackpot,
        pendingFundRequests: Array.isArray(state.pendingFundRequests) ? state.pendingFundRequests : [],
        withdrawalRequests: Array.isArray(state.withdrawalRequests) ? state.withdrawalRequests : [],
        passcodeResetRequests: Array.isArray(state.passcodeResetRequests) ? state.passcodeResetRequests : [],
        generalChat: Array.isArray(state.generalChat) ? state.generalChat : [],
        jackpotWinProbability: state.jackpotWinProbability ?? defaultState.jackpotWinProbability,
        isAiModeActive: state.isAiModeActive ?? defaultState.isAiModeActive,
        lastJackpotWinner: state.lastJackpotWinner ?? null,
        lastJackpotAmount: state.lastJackpotAmount ?? null,
        lobbyAnnouncement: state.lobbyAnnouncement ?? null,
    };

    // Deep-sanitize the players object.
    if (typeof sanitizedState.players !== 'object' || sanitizedState.players === null) {
        sanitizedState.players = defaultState.players;
    } else {
        // Ensure every player from the default state exists.
        Object.keys(defaultState.players).forEach(playerId => {
            if (!sanitizedState.players[playerId]) {
                sanitizedState.players[playerId] = defaultState.players[playerId];
            }
        });
        
        // Ensure every existing player has all necessary properties.
        Object.values(sanitizedState.players).forEach((player: any) => {
            if (!player || typeof player !== 'object') return;
            const defaultPlayer = defaultState.players[player.id] || defaultState.players['Player 1'];
            player.messages = Array.isArray(player.messages) ? player.messages : [];
            player.balance = player.balance ?? defaultPlayer.balance;
            player.totalWinnings = player.totalWinnings ?? defaultPlayer.totalWinnings;
            player.winningsTimestamp = player.winningsTimestamp === undefined ? defaultPlayer.winningsTimestamp : player.winningsTimestamp;
            player.pendingWithdrawalAmount = player.pendingWithdrawalAmount ?? defaultPlayer.pendingWithdrawalAmount;
            player.isActive = player.isActive ?? defaultPlayer.isActive;
            player.passcode = player.passcode === undefined ? defaultPlayer.passcode : player.passcode;
            player.winProbability = player.winProbability ?? defaultPlayer.winProbability;
            player.hasUnreadAgentMessages = player.hasUnreadAgentMessages ?? defaultPlayer.hasUnreadAgentMessages;
            player.hasUnreadPlayerMessages = player.hasUnreadPlayerMessages ?? defaultPlayer.hasUnreadPlayerMessages;
            player.totalBetsSoFar = player.totalBetsSoFar ?? defaultPlayer.totalBetsSoFar;
            player.totalWinningsSoFar = player.totalWinningsSoFar ?? defaultPlayer.totalWinningsSoFar;
        });
    }

    return sanitizedState;
};

// Helper to generate a random grid
const generateRandomGrid = () => {
    return Array.from({ length: GRID_SIZE }, () =>
        Array.from({ length: GRID_SIZE }, () => SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)])
    );
};


const Game = () => {
    // --- STATE MANAGEMENT ---
    const [gameState, setGameState] = useState<GameState | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isUpdating, setIsUpdating] = useState(false);
    const [isInitializing, setIsInitializing] = useState(true);
    const [currentPlayerId, setCurrentPlayerId] = useState<string | null>(null);
    const etagRef = useRef<string | null>(null);
    const prevGameStateRef = useRef<GameState | null>(null);

    // Game UI State (Client-side only)
    const [grid, setGrid] = useState<string[][]>([['?', '?', '?'], ['?', '?', '?'], ['?', '?', '?']]);
    const [currentBet, setCurrentBet] = useState<number | null>(null);
    const [spinning, setSpinning] = useState(false);
    const [message, setMessage] = useState('');
    const [lastWin, setLastWin] = useState(0);
    const [winningCells, setWinningCells] = useState<[number, number][]>([]);
    const [shakeBalance, setShakeBalance] = useState(false);
    const [toasts, setToasts] = useState<Toast[]>([]);

    // Modal State
    const [isAddFundsModalOpen, setIsAddFundsModalOpen] = useState(false);
    const [copyButtonText, setCopyButtonText] = useState('Copy');
    const [transactionRef, setTransactionRef] = useState('');
    const [isVerifying, setIsVerifying] = useState(false);
    const [verificationMessage, setVerificationMessage] = useState('');
    const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
    const [isWinningsModalOpen, setIsWinningsModalOpen] = useState(false);
    const [winningsModalStep, setWinningsModalStep] = useState<'options' | 'select_amount' | 'withdraw'>('options');
    const [withdrawalAmount, setWithdrawalAmount] = useState<number | null>(null);
    const [isWithdrawalHistoryModalOpen, setIsWithdrawalHistoryModalOpen] = useState(false);
    const [gcashNumberInput, setGcashNumberInput] = useState('');
    const [gcashNumberError, setGcashNumberError] = useState('');
    const [isForfeitureWarningModalOpen, setIsForfeitureWarningModalOpen] = useState(false);
    const [withdrawalArgs, setWithdrawalArgs] = useState<{ amount: number } | null>(null);


    // Agent State
    const [isAgentLoginModalOpen, setIsAgentLoginModalOpen] = useState(false);
    const [isAgentPanelOpen, setIsAgentPanelOpen] = useState(false);
    const [agentPasswordInput, setAgentPasswordInput] = useState('');
    const [agentLoginError, setAgentLoginError] = useState('');
    const [creditAmounts, setCreditAmounts] = useState<{ [key: string]: string }>({});
    const [directCreditAmounts, setDirectCreditAmounts] = useState<{ [playerId: string]: string }>({});
    const [newlyResetPasscode, setNewlyResetPasscode] = useState<{playerId: string; passcode: string} | null>(null);
    const [playerToReset, setPlayerToReset] = useState<string | null>(null);
    const [playerToForfeit, setPlayerToForfeit] = useState<string | null>(null);
    const [playerToClearHistory, setPlayerToClearHistory] = useState<string | null>(null);
    const [timers, setTimers] = useState<{ [playerId: string]: string }>({});
    const [agentPanelView, setAgentPanelView] = useState<'dashboard' | 'funds' | 'withdrawals' | 'resets' | 'chat' | 'general_chat'>('dashboard');
    const [isClearChatConfirmModalOpen, setIsClearChatConfirmModalOpen] = useState(false);
    const [lobbyAnnouncementInput, setLobbyAnnouncementInput] = useState('');


    // Passcode State
    const [isPasscodeModalOpen, setIsPasscodeModalOpen] = useState(false);
    const [isNewPasscodeModalOpen, setIsNewPasscodeModalOpen] = useState(false);
    const [passcodeInput, setPasscodeInput] = useState('');
    const [passcodeError, setPasscodeError] = useState('');
    const [selectedPlayerForLogin, setSelectedPlayerForLogin] = useState<string | null>(null);
    const [generatedPasscode, setGeneratedPasscode] = useState<string | null>(null);
    const [lobbyMessage, setLobbyMessage] = useState('');
    const [isForgotPasswordMode, setIsForgotPasswordMode] = useState(false);
    const [mobileNumberInput, setMobileNumberInput] = useState('');
    const [mobileNumberError, setMobileNumberError] = useState('');

    // New Feature State
    const [winCelebration, setWinCelebration] = useState<'big' | 'mega' | 'jackpot' | null>(null);
    const [isGambleModalOpen, setIsGambleModalOpen] = useState(false);
    const [gambleAmount, setGambleAmount] = useState(0);

    // Chat State
    const [isChatModalOpen, setIsChatModalOpen] = useState(false);
    const [isGeneralChatModalOpen, setIsGeneralChatModalOpen] = useState(false);
    const [playerChatInput, setPlayerChatInput] = useState('');
    const [playerGeneralChatInput, setPlayerGeneralChatInput] = useState('');
    const [agentChatInputs, setAgentChatInputs] = useState<{[playerId: string]: string}>({});
    const [agentGeneralChatInput, setAgentGeneralChatInput] = useState('');
    const [activeAgentChatId, setActiveAgentChatId] = useState<string | null>(null);
    const playerChatBodyRef = useRef<HTMLDivElement>(null);
    const agentChatBodyRef = useRef<HTMLDivElement>(null);
    const generalChatBodyRef = useRef<HTMLDivElement>(null);
    const lobbyChatBodyRef = useRef<HTMLDivElement>(null);
    
    // Guest/Lobby Chat State
    const [isNicknameModalOpen, setIsNicknameModalOpen] = useState(false);
    const [nicknameInput, setNicknameInput] = useState('');
    const [nicknameError, setNicknameError] = useState('');
    const [guestNickname, setGuestNickname] = useState<string | null>(null);
    const [lobbyChatInput, setLobbyChatInput] = useState('');
    
    // --- NOTIFICATION LOGIC ---
    const addToast = useCallback((message: string, type: Toast['type'] = 'info') => {
        const id = Date.now();
        setToasts(prevToasts => [...prevToasts, { id, message, type }]);
        setTimeout(() => {
            setToasts(prevToasts => prevToasts.filter(toast => toast.id !== id));
        }, 5000); // 5 second duration
    }, []);


    // --- API & STATE SYNC LOGIC ---
    const updateGameState = useCallback(async (updater: (draft: GameState) => GameState | void, optimisticUpdate = true, showSpinner = true) => {
        if (!JSONBLOB_CONFIG.blobId) return;
        if (showSpinner) setIsUpdating(true);

        let retries = 5;
        let lastError: Error | null = null;

        while (retries > 0) {
            try {
                // 1. Fetch current state and ETag
                const getResponse = await fetch(`${API_URL_BASE}${JSONBLOB_CONFIG.blobId}`, { cache: 'no-store', headers: { 'Accept': 'application/json' }, mode: 'cors' });
                if (!getResponse.ok && getResponse.status !== 404) {
                    throw new Error(`Network error while fetching state: ${getResponse.statusText} (${getResponse.status})`);
                }

                const currentEtag = getResponse.headers.get('ETag');
                const stateText = await getResponse.text();
                let currentState;
                if (getResponse.status === 404 || !stateText) {
                    currentState = getInitialGameState();
                } else {
                    try {
                        const parsedState = JSON.parse(stateText);
                        currentState = sanitizeState(parsedState);
                    } catch (e) {
                        console.error("Error parsing current state, re-initializing.", e);
                        currentState = getInitialGameState();
                    }
                }

                // 2. Apply updates
                const draftState = JSON.parse(JSON.stringify(currentState));
                const result = updater(draftState);
                const nextState = result === undefined ? draftState : result;

                if (optimisticUpdate) {
                    setGameState(nextState);
                }

                // 3. Write back with concurrency control
                const headers: HeadersInit = {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                };
                if (currentEtag) {
                    headers['If-Match'] = currentEtag;
                }

                const putResponse = await fetch(`${API_URL_BASE}${JSONBLOB_CONFIG.blobId}`, {
                    method: 'PUT',
                    headers: headers,
                    body: JSON.stringify(nextState),
                    mode: 'cors'
                });

                if (putResponse.ok) {
                    const newEtag = putResponse.headers.get('ETag');
                    etagRef.current = newEtag;
                    if (!optimisticUpdate) setGameState(nextState);
                    if (showSpinner) setIsUpdating(false);
                    return; // Success!
                }

                if (putResponse.status === 412) { // Conflict
                    throw new Error(`Conflict detected (412). Retrying.`);
                }
                
                throw new Error(`Failed to update game state: ${putResponse.statusText} (${putResponse.status})`);

            } catch (err: any) {
                lastError = err;
                retries--;
                console.warn(`Update attempt failed: "${err.message}". Retrying in a moment... (${retries} retries left)`);
                if (retries > 0) {
                    await new Promise(res => setTimeout(res, 500 + Math.random() * 500));
                }
            }
        }

        // If all retries fail
        console.error("Error in updateGameState after multiple retries:", lastError);
        setError("Could not save changes. The game is busy or there's a connection issue. Please try again.");
        if (showSpinner) setIsUpdating(false);

    }, []);
    
    // This combined effect handles initial load and subsequent polling.
    useEffect(() => {
        if (!JSONBLOB_CONFIG.blobId) {
            setError("JSONBlob ID is not configured.");
            setIsInitializing(false);
            return;
        }

        let isMounted = true;

        const syncState = async (isInitialLoad = false) => {
            if (isUpdating) return; // Skip polling if a write is in progress
            if (isInitialLoad) {
                setIsInitializing(true);
            }

            try {
                const response = await fetch(`${API_URL_BASE}${JSONBLOB_CONFIG.blobId}`, { cache: 'no-store', headers: { 'Accept': 'application/json' }, mode: 'cors' });
                if (!isMounted) return;

                const newEtag = response.headers.get('ETag');

                // For polling calls, if ETag hasn't changed, we can stop early.
                if (!isInitialLoad && etagRef.current && newEtag === etagRef.current) {
                    return;
                }

                if (response.ok) {
                    const data = await response.json().catch(() => null); // Graceful JSON parse
                    if (data) {
                        setGameState(sanitizeState(data));
                        etagRef.current = newEtag;
                    } else if (isInitialLoad) {
                        // Data is malformed on first load, so re-initialize.
                        console.warn("Remote state is malformed. Re-initializing.");
                        await updateGameState(() => getInitialGameState(), false);
                    }
                } else if (response.status === 404) {
                    // Blob not found. Only create it on the initial load.
                    if (isInitialLoad) {
                        console.log("No remote state found. Creating initial state.");
                        await updateGameState(() => getInitialGameState(), false);
                    } else {
                        // If it disappears mid-session, that's a critical error.
                        setError("Game session lost. Please refresh the page.");
                    }
                } else {
                    // Handle other server errors
                    throw new Error(`Server error: ${response.statusText} (${response.status})`);
                }
            } catch (err: any) {
                if (isMounted) {
                    console.error("Failed to sync game state:", err);
                     if (isInitialLoad) {
                        setError("Could not connect to game server. Please check your internet connection and refresh the page.");
                    }
                    // For subsequent polling errors, we log them but don't show a blocking error to the user.
                    // The app can continue with its last known state, and the next poll will try again.
                }
            } finally {
                if (isMounted && isInitialLoad) {
                    setIsInitializing(false);
                }
            }
        };

        syncState(true); // Initial load
        const interval = setInterval(() => syncState(false), POLLING_INTERVAL);

        return () => {
            isMounted = false;
            clearInterval(interval);
        };
    }, [updateGameState]);

    // This effect tracks the previous game state to compare for changes.
    useEffect(() => {
        prevGameStateRef.current = gameState;
    }, [gameState]);

    // This effect listens for game state changes to show notifications.
    useEffect(() => {
        if (!gameState || !prevGameStateRef.current || !currentPlayerId) {
            return;
        }

        const prevPlayerState = prevGameStateRef.current.players[currentPlayerId];
        const currentPlayerState = gameState.players[currentPlayerId];

        if (!prevPlayerState || !currentPlayerState) return;

        // Balance increase notification
        const balanceDiff = currentPlayerState.balance - prevPlayerState.balance;
        const winningsTransfer = prevPlayerState.totalWinnings - currentPlayerState.totalWinnings;
        if (balanceDiff > 0 && Math.round(balanceDiff) !== Math.round(winningsTransfer)) {
             addToast(`Funds added: +₱${Math.floor(balanceDiff)}`, 'success');
        }

        // New agent message notification
        if (currentPlayerState.hasUnreadAgentMessages && !prevPlayerState.hasUnreadAgentMessages && !isChatModalOpen) {
            addToast('You have a new message from the agent.', 'info');
        }

        // Withdrawal status change notifications
        const prevWithdrawals = prevGameStateRef.current.withdrawalRequests.filter(r => r.playerId === currentPlayerId);
        const currentWithdrawals = gameState.withdrawalRequests.filter(r => r.playerId === currentPlayerId);

        currentWithdrawals.forEach(currentReq => {
            const prevReq = prevWithdrawals.find(pr => pr.timestamp === currentReq.timestamp);
            if (prevReq && prevReq.status === 'pending') {
                if (currentReq.status === 'paid') {
                    addToast(`Withdrawal of ₱${Math.floor(currentReq.amount)} approved!`, 'success');
                } else if (currentReq.status === 'rejected') {
                    addToast(`Withdrawal of ₱${Math.floor(currentReq.amount)} rejected.`, 'error');
                }
            }
        });

    }, [gameState, currentPlayerId, isChatModalOpen, addToast]);


    // Derived State for the current player
    const playersState = gameState?.players;
    const progressiveJackpot = gameState?.progressiveJackpot ?? INITIAL_JACKPOT;
    const pendingRequests = gameState?.pendingFundRequests ?? [];
    const withdrawalRequests = gameState?.withdrawalRequests ?? [];
    const passcodeResetRequests = gameState?.passcodeResetRequests ?? [];
    const generalChat = gameState?.generalChat ?? [];
    
    const currentPlayer = (currentPlayerId && playersState) ? playersState[currentPlayerId] : null;
    const balance = currentPlayer?.balance ?? 0;
    const totalWinnings = currentPlayer?.totalWinnings ?? 0;
    const pendingWithdrawalAmount = currentPlayer?.pendingWithdrawalAmount ?? 0;
    const activeAgentChat = (activeAgentChatId && playersState) ? playersState[activeAgentChatId] : null;
    const allSlotsActive = playersState ? Object.values(playersState).every(p => p.isActive) : false;

    useEffect(() => {
        if (currentPlayerId) {
            setMessage('Add funds or place a bet to start!');
        }
    }, [currentPlayerId]);
    
     useEffect(() => {
        if (!isAgentPanelOpen || !playersState) return;

        const interval = setInterval(() => {
            const newTimers: { [playerId: string]: string } = {};
            Object.values(playersState).forEach(player => {
                if (player.totalWinnings > 0 && player.winningsTimestamp) {
                    const endTime = player.winningsTimestamp + 24 * 60 * 60 * 1000;
                    const now = Date.now();
                    const timeLeft = endTime - now;

                    if (timeLeft <= 0) {
                        newTimers[player.id] = 'Ready to Forfeit';
                    } else {
                        const hours = Math.floor(timeLeft / (1000 * 60 * 60));
                        const minutes = Math.floor((timeLeft / 1000 / 60) % 60);
                        const seconds = Math.floor((timeLeft / 1000) % 60);
                        newTimers[player.id] = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
                    }
                } else {
                    newTimers[player.id] = 'N/A';
                }
            });
            setTimers(newTimers);
        }, 1000);

        return () => clearInterval(interval);
    }, [isAgentPanelOpen, playersState]);

    useEffect(() => {
        if (playerChatBodyRef.current) {
            playerChatBodyRef.current.scrollTop = playerChatBodyRef.current.scrollHeight;
        }
    }, [currentPlayer?.messages]);

    useEffect(() => {
        if (agentChatBodyRef.current) {
            agentChatBodyRef.current.scrollTop = agentChatBodyRef.current.scrollHeight;
        }
    }, [activeAgentChat?.messages]);
    
    useEffect(() => {
        if (isAgentPanelOpen && gameState?.lobbyAnnouncement) {
            setLobbyAnnouncementInput(gameState.lobbyAnnouncement);
        } else if (!isAgentPanelOpen) {
            setLobbyAnnouncementInput('');
        }
    }, [isAgentPanelOpen, gameState?.lobbyAnnouncement]);
    
    const scrollChatToBottom = (ref: React.RefObject<HTMLDivElement>) => {
        if (ref.current) {
            ref.current.scrollTop = ref.current.scrollHeight;
        }
    };

    useEffect(() => scrollChatToBottom(generalChatBodyRef), [generalChat, isGeneralChatModalOpen, agentPanelView]);
    useEffect(() => scrollChatToBottom(lobbyChatBodyRef), [generalChat]);


    // --- PLAYER MANAGEMENT & PASSCODE ---
    const handlePlayerSelect = (playerId: string) => {
        if (!playersState) return;
        setLobbyMessage('');
        const player = playersState[playerId];

        // The check that prevented re-entry into an active slot has been removed.
        // Now, clicking an active player will proceed to the passcode modal.

        setSelectedPlayerForLogin(playerId);

        if (player.passcode === null) {
            const newPasscode = Math.floor(1000 + Math.random() * 9000).toString();
            setGeneratedPasscode(newPasscode);
            updateGameState(draft => {
                if(draft.players[playerId].passcode === null) {
                    draft.players[playerId].passcode = newPasscode;
                }
            });
            setIsNewPasscodeModalOpen(true);
        } else {
            setPasscodeInput('');
            setPasscodeError('');
            setIsForgotPasswordMode(false);
            setMobileNumberInput('');
            setMobileNumberError('');
            setIsPasscodeModalOpen(true);
        }
    };

    const handleNewPasscodeContinue = () => {
        if (selectedPlayerForLogin) {
            updateGameState(draft => {
                draft.players[selectedPlayerForLogin].isActive = true;
            });
            setCurrentPlayerId(selectedPlayerForLogin);
            setIsNewPasscodeModalOpen(false);
            setGeneratedPasscode(null);
        }
    };
    
    const handleNewPasscodeCancel = () => {
        if (selectedPlayerForLogin) {
            updateGameState(draft => {
                 draft.players[selectedPlayerForLogin].passcode = null;
            });
        }
        setIsNewPasscodeModalOpen(false);
        setGeneratedPasscode(null);
        setSelectedPlayerForLogin(null);
    };

    const handlePasscodeLogin = () => {
        if (!selectedPlayerForLogin || !playersState) return;
        const player = playersState[selectedPlayerForLogin];
        if (player.passcode === passcodeInput) {
            updateGameState(draft => {
                draft.players[selectedPlayerForLogin].isActive = true;
            });
            setCurrentPlayerId(selectedPlayerForLogin);
            setIsPasscodeModalOpen(false);
            setPasscodeInput('');
        } else {
            setPasscodeError('Incorrect passcode. Please try again.');
            setPasscodeInput('');
        }
    };

    const handleForgotPasswordClick = () => {
        setPasscodeError('');
        setMobileNumberError('');
        setMobileNumberInput('');
        setIsForgotPasswordMode(true);
    };

    const handleRequestReset = () => {
        if (!selectedPlayerForLogin) return;

        if (!/^\d{11}$/.test(mobileNumberInput)) {
            setMobileNumberError('Please enter a valid 11-digit mobile number.');
            return;
        }
        setMobileNumberError('');

        updateGameState(draft => {
            if (!draft.passcodeResetRequests.some(req => req.playerId === selectedPlayerForLogin)) {
                 draft.passcodeResetRequests.push({ playerId: selectedPlayerForLogin, mobileNumber: mobileNumberInput });
            }
        });
        
        setIsPasscodeModalOpen(false);
        setIsForgotPasswordMode(false);
        setMobileNumberInput('');
        setLobbyMessage("Password Reset is now pending: Agent's approval needed.");
        setTimeout(() => setLobbyMessage(''), 5000);
        setSelectedPlayerForLogin(null);
    };


    const handleBackToLobby = () => {
        if (!currentPlayerId) return;
        // Don't update the shared game state. The player's slot remains 'active'.
        // This just resets the local UI state to return the user to the lobby.
        // They can log back into their active session using their passcode.
        setCurrentPlayerId(null);
        setCurrentBet(null);
        setLastWin(0);
        setWinningCells([]);
    };

    // --- GAME LOGIC ---
    const handleBetSelect = (amount: number) => {
        if (spinning || lastWin > 0) return;
        if (balance >= amount) {
            setCurrentBet(amount);
            setMessage(`Bet set to ₱${amount}`);
        } else {
            setMessage('Not enough balance for this bet.');
            setShakeBalance(true);
            setTimeout(() => setShakeBalance(false), 500);
        }
    };

    const handleMaxBet = () => {
        if (spinning || lastWin > 0) return;
        if (balance > 0) {
            setCurrentBet(balance);
            setMessage('Max Bet! Good luck!');
        } else {
            setMessage('Not enough to place a bet!');
            setShakeBalance(true);
            setTimeout(() => setShakeBalance(false), 500);
        }
    };
    
    const generateJackpotGrid = () => {
        const grid = generateRandomGrid();
        grid[1] = ['7', '7', '7'];
        return grid;
    };

    const generateWinningGrid = () => {
        while (true) {
            const grid = generateRandomGrid(); // Start with a random grid for variety
            const winType = Math.floor(Math.random() * 3); // 0: row, 1: column, 2: diagonal
            const winSymbol = SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)];

            if (winType === 0) { // Force a row win
                const rowIndex = Math.floor(Math.random() * GRID_SIZE);
                for (let j = 0; j < GRID_SIZE; j++) {
                    grid[rowIndex][j] = winSymbol;
                }
            } else if (winType === 1) { // Force a column win
                const colIndex = Math.floor(Math.random() * GRID_SIZE);
                for (let i = 0; i < GRID_SIZE; i++) {
                    grid[i][colIndex] = winSymbol;
                }
            } else { // Force a diagonal win
                if (Math.random() < 0.5) { // Top-left to bottom-right
                    for (let i = 0; i < GRID_SIZE; i++) {
                        grid[i][i] = winSymbol;
                    }
                } else { // Top-right to bottom-left
                    for (let i = 0; i < GRID_SIZE; i++) {
                        grid[i][GRID_SIZE - 1 - i] = winSymbol;
                    }
                }
            }
            // Check if we accidentally made a jackpot
            if (grid[1][0] === '7' && grid[1][1] === '7' && grid[1][2] === '7') {
                continue; // if so, retry
            }
            return grid;
        }
    };


    const handleSpin = () => {
        if (!currentBet || !currentPlayerId) {
            setMessage('Please place a bet first!');
            return;
        }
        if (balance < currentBet) {
            setMessage('Not enough credits!');
            setShakeBalance(true);
            setTimeout(() => setShakeBalance(false), 500);
            return;
        }

        setSpinning(true);
        const jackpotContribution = currentBet * JACKPOT_CONTRIBUTION_RATE;
        
        updateGameState(draft => {
            const player = draft.players[currentPlayerId];
            player.balance -= currentBet;
            player.totalBetsSoFar = (player.totalBetsSoFar || 0) + currentBet;
            draft.progressiveJackpot += jackpotContribution;
        });

        setLastWin(0);
        setWinningCells([]);
        setMessage('Spinning...');

        setTimeout(() => {
            let newGrid: string[][];
            const playerWinProb = currentPlayer?.winProbability ?? 0.1;
            const jackpotWinProb = gameState?.jackpotWinProbability ?? 0.05;

            // Jackpot Roll: This is the ONLY way a jackpot can be won.
            if (Math.random() < jackpotWinProb) {
                newGrid = generateJackpotGrid();
            } 
            // Regular Win Roll
            else if (Math.random() < playerWinProb) {
                newGrid = generateWinningGrid(); // This function avoids creating jackpots.
            } 
            // Losing Spin
            else {
                // Generate a random grid, but ensure it's not a jackpot by chance.
                while (true) {
                    newGrid = generateRandomGrid();
                    if (newGrid[1][0] === '7' && newGrid[1][1] === '7' && newGrid[1][2] === '7') {
                        continue; // Accidental jackpot, re-generate.
                    }
                    break; // Grid is safe to use.
                }
            }
            
            setGrid(newGrid);

            const { totalWin, newWinningCells, isJackpot } = checkWin(newGrid, currentBet);
            
            if (isJackpot) {
                const jackpotWinAmount = progressiveJackpot;
                setMessage(`🎉 JACKPOT! You won ₱${Math.floor(jackpotWinAmount)}! 🎉`);
                addToast(`🎉 JACKPOT! You won ₱${Math.floor(jackpotWinAmount)}! 🎉`, 'jackpot');
                setWinningCells(newWinningCells);
                setWinCelebration('jackpot');

                // Instantly credit jackpot win
                updateGameState(draft => {
                    const player = draft.players[currentPlayerId];
                    player.totalWinnings += jackpotWinAmount;
                    player.totalWinningsSoFar = (player.totalWinningsSoFar || 0) + jackpotWinAmount;
                    player.winningsTimestamp = Date.now();
                    draft.progressiveJackpot = INITIAL_JACKPOT; // Reset jackpot
                    draft.lastJackpotWinner = player.id;
                    draft.lastJackpotAmount = jackpotWinAmount;
                }, false); // don't optimistically update jackpot, wait for server
                
                setSpinning(false);
            } else if (totalWin > 0) {
                // Don't add to balance yet, wait for gamble or collect decision
                setGambleAmount(totalWin);
                setLastWin(totalWin);
                setMessage(`You won ₱${totalWin}! Gamble or Collect?`);
                setWinningCells(newWinningCells);
                
                if (totalWin >= currentBet * MEGA_WIN_MULTIPLIER) {
                    setWinCelebration('mega');
                } else if (totalWin >= currentBet * BIG_WIN_MULTIPLIER) {
                    setWinCelebration('big');
                }
                setSpinning(false);
            } else {
                setMessage('Try again!');
                setSpinning(false);
            }
        }, 1000);
    };

    const checkWin = (currentGrid: string[][], bet: number) => {
        let totalWin = 0;
        let isJackpot = false;
        const newWinningCells: [number, number][] = [];

        const addWinningCells = (indices: [number, number][]) => {
            indices.forEach(index => {
                if (!newWinningCells.some(cell => cell[0] === index[0] && cell[1] === index[1])) {
                    newWinningCells.push(index);
                }
            });
        };
        
        // Check for Jackpot on middle row
        if (currentGrid[1][0] === '7' && currentGrid[1][1] === '7' && currentGrid[1][2] === '7') {
            isJackpot = true;
            addWinningCells([[1, 0], [1, 1], [1, 2]]);
            return { totalWin: 0, newWinningCells, isJackpot };
        }

        // Check rows (Horizontal - x3 multiplier)
        for (let i = 0; i < GRID_SIZE; i++) {
            if (currentGrid[i][0] === currentGrid[i][1] && currentGrid[i][1] === currentGrid[i][2]) {
                totalWin += bet * 3;
                addWinningCells([[i, 0], [i, 1], [i, 2]]);
            }
        }

        // Check columns (Vertical - x2 multiplier)
        for (let j = 0; j < GRID_SIZE; j++) {
            if (currentGrid[0][j] === currentGrid[1][j] && currentGrid[1][j] === currentGrid[2][j]) {
                totalWin += bet * 2;
                addWinningCells([[0, j], [1, j], [2, j]]);
            }
        }

        // Check diagonals (Diagonal - x1 multiplier)
        if (currentGrid[0][0] === currentGrid[1][1] && currentGrid[1][1] === currentGrid[2][2]) {
            totalWin += bet * 1;
            addWinningCells([[0, 0], [1, 1], [2, 2]]);
        }
        if (currentGrid[0][2] === currentGrid[1][1] && currentGrid[1][1] === currentGrid[2][0]) {
            totalWin += bet * 1;
            addWinningCells([[0, 2], [1, 1], [2, 0]]);
        }
        
        return { totalWin, newWinningCells, isJackpot };
    };


    // --- GAMBLE FEATURE LOGIC ---
    const handleGamble = () => {
        if (lastWin > 0) {
            setIsGambleModalOpen(true);
        }
    };

    const handleCollect = () => {
        if (!currentPlayerId || lastWin <= 0) return;
        updateGameState(draft => {
            const player = draft.players[currentPlayerId];
            player.totalWinnings += lastWin;
            player.totalWinningsSoFar = (player.totalWinningsSoFar || 0) + lastWin;
            player.winningsTimestamp = Date.now(); // Start forfeiture timer
        });
        setMessage(`₱${Math.floor(lastWin)} added to Total Winnings!`);
        setLastWin(0);
        setWinningCells([]);
        setWinCelebration(null);
    };

    const handleConfirmGamble = () => {
        if (!currentPlayerId) return;
        
        const success = Math.random() < 0.5; // 50% chance
        setIsGambleModalOpen(false);
        if (success) {
            const doubledWin = gambleAmount * 2;
            updateGameState(draft => {
                const player = draft.players[currentPlayerId];
                player.totalWinnings += doubledWin;
                player.totalWinningsSoFar = (player.totalWinningsSoFar || 0) + doubledWin;
                player.winningsTimestamp = Date.now(); // Start forfeiture timer
            });
            setMessage(`Gamble WIN! ₱${doubledWin} added to Total Winnings! 🎉`);
        } else {
            // Balance already reduced by bet, so no change needed.
            setMessage('Gamble LOST! Better luck next time.');
        }
        setLastWin(0);
        setGambleAmount(0);
        setWinningCells([]);
        setWinCelebration(null);
    };


    // --- MODAL & FUNDS LOGIC ---
    const openAddFundsModal = () => {
        setCopyButtonText('Copy');
        setTransactionRef('');
        setVerificationMessage('');
        setIsVerifying(false);
        setIsAddFundsModalOpen(true);
    };

    const handleCopy = () => {
        navigator.clipboard.writeText('09161517995');
        setCopyButtonText('Copied!');
        setTimeout(() => setCopyButtonText('Copy'), 2000);
    };

    const handleConfirmPayment = () => {
        if (!transactionRef.trim() || !currentPlayerId) {
            setVerificationMessage('Please enter a reference number.');
            return;
        }
        setIsVerifying(true);
        setVerificationMessage('Verifying payment, please wait...');

        setTimeout(() => {
            updateGameState(draft => {
                const newRequest: PendingRequest = { playerId: currentPlayerId, ref: transactionRef.trim() };
                draft.pendingFundRequests.push(newRequest);
            });
            setIsVerifying(false);
            setVerificationMessage('Request submitted! An agent will review it shortly.');
            setTimeout(() => setIsAddFundsModalOpen(false), 2000);
        }, 1500);
    };

    const openWinningsModal = () => {
        if (totalWinnings > 0) {
            setWinningsModalStep('options');
            setGcashNumberInput('');
            setGcashNumberError('');
            setWithdrawalAmount(null);
            setIsWinningsModalOpen(true);
        }
    };

    const openWinningsFlow = () => {
        if (pendingWithdrawalAmount > 0) {
            setIsWithdrawalHistoryModalOpen(true);
        } else if (totalWinnings > 0) {
            openWinningsModal();
        }
    };

    const handleUseWinnings = () => {
        if (!currentPlayerId || totalWinnings <= 0) return;
        updateGameState(draft => {
            const player = draft.players[currentPlayerId];
            player.balance += player.totalWinnings;
            player.totalWinnings = 0;
            player.winningsTimestamp = null; // Clear timer
        });
        setMessage(`₱${Math.floor(totalWinnings)} moved to your Balance!`);
        setIsWinningsModalOpen(false);
    };

    const handleInitiateWithdrawal = () => {
        setWinningsModalStep('select_amount');
    };
    
    const handleSelectWithdrawalAmount = (amount: number) => {
        if (amount < totalWinnings) {
            setWithdrawalArgs({ amount });
            setIsForfeitureWarningModalOpen(true);
        } else {
            setWithdrawalAmount(amount);
            setWinningsModalStep('withdraw');
        }
    };
    
    const handleConfirmPartialWithdrawal = () => {
        if (withdrawalArgs) {
            setWithdrawalAmount(withdrawalArgs.amount);
            setWinningsModalStep('withdraw');
            setWithdrawalArgs(null);
            setIsForfeitureWarningModalOpen(false);
        }
    };
    
    const handleCancelPartialWithdrawal = () => {
        setWithdrawalArgs(null);
        setIsForfeitureWarningModalOpen(false);
    };


    const handleConfirmWithdrawal = () => {
        if (!/^(09)\d{9}$/.test(gcashNumberInput)) {
            setGcashNumberError('Please enter a valid 11-digit GCash number starting with 09.');
            return;
        }
        setGcashNumberError('');

        if (!currentPlayerId || !withdrawalAmount || totalWinnings < withdrawalAmount) return;

        updateGameState(draft => {
            const remainingWinnings = totalWinnings - withdrawalAmount;

            const newRequest: WithdrawalRequest = {
                playerId: currentPlayerId,
                amount: withdrawalAmount,
                gcashNumber: gcashNumberInput,
                timestamp: new Date().toISOString(),
                status: 'pending',
            };

            draft.withdrawalRequests.push(newRequest);

            const player = draft.players[currentPlayerId];
            player.pendingWithdrawalAmount = withdrawalAmount;
            player.totalWinnings = remainingWinnings;
            // Reset the timer if there are remaining winnings, otherwise clear it
            player.winningsTimestamp = remainingWinnings > 0 ? Date.now() : null;
        });

        setMessage('Withdrawal request sent to agent for processing.');
        setIsWinningsModalOpen(false);
        setWithdrawalAmount(null);
    };


    // --- CHAT LOGIC ---
    const getSenderTypeAndSelfStatus = (sender: string, selfId: string | null) => {
        let type = 'guest';
        if (sender === 'Agent') {
            type = 'agent';
        } else if (playersState && Object.keys(playersState).includes(sender)) {
            type = 'player';
        }
        const isSelf = selfId ? sender === selfId : false;
        return `${type} ${isSelf ? 'self' : ''}`;
    };

    const openChatModal = () => {
        if (!currentPlayerId) return;
        setIsChatModalOpen(true);
        updateGameState(draft => {
            draft.players[currentPlayerId].hasUnreadAgentMessages = false;
        });
    };

    const handlePlayerSendMessage = () => {
        if (!currentPlayerId || !playerChatInput.trim()) return;
        const newMessage: ChatMessage = { sender: 'player', text: playerChatInput.trim(), timestamp: Date.now() };
        updateGameState(draft => {
            const player = draft.players[currentPlayerId];
            player.messages.push(newMessage);
            player.hasUnreadPlayerMessages = true; // Notifies agent
        });
        setPlayerChatInput('');
    };

    const handleAgentSendMessage = () => {
        if (!activeAgentChatId || !agentChatInputs[activeAgentChatId]?.trim()) return;
        const newMessage: ChatMessage = { sender: 'agent', text: agentChatInputs[activeAgentChatId].trim(), timestamp: Date.now() };
        updateGameState(draft => {
            const player = draft.players[activeAgentChatId];
            player.messages.push(newMessage);
            player.hasUnreadAgentMessages = true; // Notifies player
        });
        // Clear input for that specific chat
        setAgentChatInputs(prev => ({ ...prev, [activeAgentChatId]: '' }));
    };
    
    const handleAgentChatInputChange = (text: string) => {
        if (!activeAgentChatId) return;
        setAgentChatInputs(prev => ({ ...prev, [activeAgentChatId]: text }));
    };

    const handleSelectAgentChat = (playerId: string) => {
        setActiveAgentChatId(playerId);
        updateGameState(draft => {
            draft.players[playerId].hasUnreadPlayerMessages = false;
        });
    };
    
    const openGeneralChatModal = () => {
        setIsGeneralChatModalOpen(true);
    };

    const handlePlayerSendGeneralMessage = () => {
        if (!currentPlayerId || !playerGeneralChatInput.trim()) return;
        const newMessage: GeneralChatMessage = { sender: currentPlayerId, text: playerGeneralChatInput.trim(), timestamp: Date.now() };
        updateGameState(draft => {
            draft.generalChat.push(newMessage);
        });
        setPlayerGeneralChatInput('');
    };
    
    const handleLobbySendMessage = () => {
        if (!lobbyChatInput.trim()) return;
        if (!guestNickname) {
            setIsNicknameModalOpen(true);
            return;
        }
        const newMessage: GeneralChatMessage = {
            sender: guestNickname,
            text: lobbyChatInput.trim(),
            timestamp: Date.now()
        };
        updateGameState(draft => {
            draft.generalChat.push(newMessage);
        });
        setLobbyChatInput('');
    };

    const handleSetNickname = () => {
        const trimmedNickname = nicknameInput.trim();
        if (!trimmedNickname) {
            setNicknameError('Nickname cannot be empty.');
            return;
        }
        const allPlayerIds = playersState ? Object.keys(playersState) : [];
        if (trimmedNickname.toLowerCase() === 'agent' || allPlayerIds.some(id => id.toLowerCase() === trimmedNickname.toLowerCase())) {
            setNicknameError('This name is reserved. Please choose another.');
            return;
        }
        setGuestNickname(trimmedNickname);
        setIsNicknameModalOpen(false);
        setNicknameInput('');
        setNicknameError('');
    };

    const handleAgentSendGeneralMessage = () => {
        if (!agentGeneralChatInput.trim()) return;
        const newMessage: GeneralChatMessage = { sender: 'Agent', text: agentGeneralChatInput.trim(), timestamp: Date.now() };
        updateGameState(draft => {
            draft.generalChat.push(newMessage);
        });
        setAgentGeneralChatInput('');
    };


    // --- AGENT & AI LOGIC ---
    const aiUpdateTimeoutRef = useRef<number | null>(null);

    useEffect(() => {
        return () => {
            if (aiUpdateTimeoutRef.current) {
                clearTimeout(aiUpdateTimeoutRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (!gameState?.isAiModeActive || isUpdating) {
            if (aiUpdateTimeoutRef.current) {
                clearTimeout(aiUpdateTimeoutRef.current);
                aiUpdateTimeoutRef.current = null;
            }
            return;
        }

        if (!aiUpdateTimeoutRef.current) {
            aiUpdateTimeoutRef.current = window.setTimeout(() => {
                updateGameState(draft => {
                    let probabilitiesChanged = false;

                    Object.values(draft.players).forEach(player => {
                        if (!player.isActive) return;

                        const totalBets = player.totalBetsSoFar || 0;
                        const totalWinnings = player.totalWinningsSoFar || 0;
                        let newProbability: number;

                        // Stage 1: New Player Engagement
                        if (totalBets < 500) {
                            newProbability = 0.35; // Generous win rate for new players to get them hooked.
                        } 
                        // Stage 2: RTP-based Adjustment for Established Players
                        else {
                            const actualRTP = totalBets > 0 ? totalWinnings / totalBets : 0;

                            if (actualRTP > 1.1) { // Player is winning a lot ( >110% RTP)
                                // Cool down the player to protect agent profit, but don't shut them off.
                                newProbability = 0.05;
                            } else if (actualRTP > 0.95) { // Player is winning slightly (95-110% RTP)
                                // Player is in a good spot, gently guide them towards the target RTP.
                                newProbability = 0.10;
                            } else if (actualRTP > 0.80) { // Player is in the ideal profitability zone (80-95% RTP)
                                // This is the sweet spot. Maintain a solid win rate to keep it fun.
                                newProbability = 0.15;
                            } else if (actualRTP > 0.60) { // Player is losing more than desired (60-80% RTP)
                                // Increase win rate to prevent frustration and encourage more play.
                                newProbability = 0.20;
                            } else { // Player is on a significant losing streak ( <60% RTP)
                                // Give a noticeable boost to help the player recover and maintain engagement.
                                newProbability = 0.25;
                            }
                        }

                        if (player.winProbability !== newProbability) {
                            player.winProbability = newProbability;
                            probabilitiesChanged = true;
                        }
                    });

                    if (probabilitiesChanged) {
                        console.log("AI adjusted player win rates based on RTP balancing.");
                    }
                }, false, false); // Run as a silent, non-optimistic update

                aiUpdateTimeoutRef.current = null;
            }, 3000); // AI runs every 3 seconds
        }
    }, [gameState, isUpdating, updateGameState]);


    const openAgentLoginModal = () => {
        setAgentPasswordInput('');
        setAgentLoginError('');
        setIsAgentLoginModalOpen(true);
    };

    const handleEnableAi = () => {
        updateGameState(draft => {
            draft.isAiModeActive = true;
        });
        addToast("AI Mode has been enabled.", 'success');
    };

    const handleDisableAi = () => {
        updateGameState(draft => {
            draft.isAiModeActive = false;
            Object.values(draft.players).forEach(p => {
                p.winProbability = 0.1; // Reset to default
            });
        });
        addToast("AI Mode has been disabled.", 'info');
    };

    const handleAgentLogin = () => {
        if (agentPasswordInput === "@EeDyolc2662") {
            setIsAgentLoginModalOpen(false);
            setIsAgentPanelOpen(true);
            setAgentLoginError('');
            setAgentPasswordInput('');
            setActiveAgentChatId(null);
            setAgentPanelView('dashboard');
        } else {
            setAgentLoginError('Incorrect password. Please try again.');
        }
    };

    const handleDirectCreditAmountChange = (playerId: string, amount: string) => {
        const numericAmount = amount.replace(/[^0-9]/g, '');
        setDirectCreditAmounts(prev => ({ ...prev, [playerId]: numericAmount }));
    };

    const handleDirectCredit = (playerId: string) => {
        const amountStr = directCreditAmounts[playerId];
        if (!amountStr) return;

        const amount = parseInt(amountStr, 10);
        if (amount > 0) {
            updateGameState(draft => {
                 draft.players[playerId].balance += amount;
            });
            const newDirectCreditAmounts = { ...directCreditAmounts };
            delete newDirectCreditAmounts[playerId];
            setDirectCreditAmounts(newDirectCreditAmounts);
        }
    };

    const handleCreditAmountChange = (ref: string, amount: string) => {
        const numericAmount = amount.replace(/[^0-9]/g, '');
        setCreditAmounts(prev => ({ ...prev, [ref]: numericAmount }));
    };

    const handleCredit = (request: PendingRequest) => {
        const amount = parseInt(creditAmounts[request.ref] || '0', 10);
        if (amount > 0) {
            updateGameState(draft => {
                const playerToCredit = draft.players[request.playerId];
                if (playerToCredit) {
                    playerToCredit.balance += amount;
                }
                draft.pendingFundRequests = draft.pendingFundRequests.filter(r => r.ref !== request.ref);
            });
            const newCreditAmounts = { ...creditAmounts };
            delete newCreditAmounts[request.ref];
            setCreditAmounts(newCreditAmounts);
        }
    };

    const handleReject = (request: PendingRequest) => {
        updateGameState(draft => {
            draft.pendingFundRequests = draft.pendingFundRequests.filter(r => r.ref !== request.ref);
        });
    };

    const handleGeneratePasscodeForReset = (playerId: string) => {
        const newPasscode = Math.floor(1000 + Math.random() * 9000).toString();
        updateGameState(draft => {
            const request = draft.passcodeResetRequests.find(req => req.playerId === playerId);
            if (request) {
                request.newPasscode = newPasscode;
            }
        });
        setNewlyResetPasscode(null); // Clear any previous 'done' message
    };
    
    const handleCompletePasscodeReset = (requestToComplete: PasscodeResetRequest) => {
        if (!requestToComplete.newPasscode) return;
    
        updateGameState(draft => {
            // Update player's passcode
            const player = draft.players[requestToComplete.playerId];
            if (player) {
                player.passcode = requestToComplete.newPasscode!;
            }
            // Remove the request
            draft.passcodeResetRequests = draft.passcodeResetRequests.filter(req => req.playerId !== requestToComplete.playerId);
        });
        
        // Show confirmation message
        setNewlyResetPasscode({ playerId: requestToComplete.playerId, passcode: requestToComplete.newPasscode });
    };
    
    const handleDeletePasscodeReset = (playerId: string) => {
        updateGameState(draft => {
            draft.passcodeResetRequests = draft.passcodeResetRequests.filter(req => req.playerId !== playerId);
        });
        // Clear confirmation message if it was for the deleted player
        if (newlyResetPasscode?.playerId === playerId) {
            setNewlyResetPasscode(null);
        }
    };

    const handleTogglePlayerStatus = (playerId: string) => {
        updateGameState(draft => {
            const player = draft.players[playerId];
            if (!player) return;

            const newIsActive = !player.isActive;
            player.isActive = newIsActive;
            if (currentPlayerId === playerId && !newIsActive) {
                setCurrentPlayerId(null); // Boot self if agent deactivates
            }
        });
    };

    const handleWinProbabilityChange = (playerId: string, value: string) => {
        const probability = parseFloat(value);
        if (!isNaN(probability) && !gameState?.isAiModeActive) { // Prevent manual change if AI is on
            updateGameState(draft => {
                draft.players[playerId].winProbability = probability;
            });
        }
    };

    const handleJackpotWinProbabilityChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const probability = parseFloat(e.target.value);
        if (!isNaN(probability)) {
            updateGameState(draft => {
                draft.jackpotWinProbability = probability;
            });
        }
    };

    const handleOpenResetConfirmation = (playerId: string) => {
        setPlayerToReset(playerId);
    };

    const handleCancelReset = () => {
        setPlayerToReset(null);
    };

    const handleConfirmResetPlayer = () => {
        if (!playerToReset) return;
        updateGameState(draft => {
            const initialPlayerState = getInitialGameState().players[playerToReset];
            draft.players[playerToReset] = initialPlayerState;
            // Also clear withdrawal history for this player as part of the full reset.
            draft.withdrawalRequests = draft.withdrawalRequests.filter(
                req => req.playerId !== playerToReset
            );
        });

        if (currentPlayerId === playerToReset) setCurrentPlayerId(null);
        if (activeAgentChatId === playerToReset) setActiveAgentChatId(null);
        setPlayerToReset(null);
    };
    
    const handleOpenClearHistoryConfirmation = (playerId: string) => {
        setPlayerToClearHistory(playerId);
    };

    const handleConfirmClearHistory = () => {
        if (!playerToClearHistory) return;
        updateGameState(draft => {
            draft.withdrawalRequests = draft.withdrawalRequests.filter(
                req => req.playerId !== playerToClearHistory
            );
        });
        setPlayerToClearHistory(null);
        addToast(`Withdrawal history for ${playerToClearHistory} cleared.`, 'success');
    };

    const handleCancelClearHistory = () => {
        setPlayerToClearHistory(null);
    };


    const handleApproveWithdrawal = (requestToUpdate: WithdrawalRequest) => {
        updateGameState(draft => {
            const req = draft.withdrawalRequests.find(r => r.timestamp === requestToUpdate.timestamp && r.playerId === requestToUpdate.playerId);
            if (req) req.status = 'paid';
            draft.players[requestToUpdate.playerId].pendingWithdrawalAmount = 0;
        });
    };

    const handleRejectWithdrawal = (requestToReject: WithdrawalRequest) => {
        updateGameState(draft => {
            const playerToRefund = draft.players[requestToReject.playerId];
            if (playerToRefund) {
                playerToRefund.totalWinnings += requestToReject.amount;
                playerToRefund.winningsTimestamp = Date.now(); // Reset timer on refund
                playerToRefund.pendingWithdrawalAmount = 0;
            }
            const req = draft.withdrawalRequests.find(r => r.timestamp === requestToReject.timestamp && r.playerId === requestToReject.playerId);
            if (req) req.status = 'rejected';
        });
    };
    
    const handleOpenForfeitConfirmation = (playerId: string) => {
        setPlayerToForfeit(playerId);
    };
    
    const handleConfirmForfeitWinnings = () => {
        if (!playerToForfeit) return;
        updateGameState(draft => {
            draft.players[playerToForfeit].totalWinnings = 0;
            draft.players[playerToForfeit].winningsTimestamp = null;
        });
        setPlayerToForfeit(null);
    };
    
    const handleOpenClearChatConfirmation = () => {
        setIsClearChatConfirmModalOpen(true);
    };

    const handleConfirmClearGeneralChat = () => {
        updateGameState(draft => {
            draft.generalChat = [];
        });
        setIsClearChatConfirmModalOpen(false);
        addToast("General chat has been cleared.", 'success');
    };

    const handleCancelClearGeneralChat = () => {
        setIsClearChatConfirmModalOpen(false);
    };

    const handleClearWinnerAnnouncement = () => {
        updateGameState(draft => {
            draft.lastJackpotWinner = null;
            draft.lastJackpotAmount = null;
        });
        addToast("Jackpot winner announcement cleared.", 'success');
    };

    const handleSetLobbyAnnouncement = () => {
        if (!lobbyAnnouncementInput.trim()) return;
        updateGameState(draft => {
            draft.lobbyAnnouncement = lobbyAnnouncementInput.trim();
        });
        addToast("Lobby announcement has been set.", 'success');
    };

    const handleClearLobbyAnnouncement = () => {
        updateGameState(draft => {
            draft.lobbyAnnouncement = null;
        });
        setLobbyAnnouncementInput(''); // Also clear the input field
        addToast("Lobby announcement cleared.", 'info');
    };


    // --- UI HELPERS & RENDER ---
    const LoadingScreen = () => (
        <div className="loading-container">
            <div className="loading-spinner"></div>
            <p>Loading Game...</p>
        </div>
    );
    
    const ErrorScreen = ({ message }: { message: string }) => (
        <div className="error-container">
            <h2>Oops!</h2>
            <p>{message}</p>
        </div>
    );

    if (isInitializing) return <LoadingScreen />;
    if (error) return <ErrorScreen message={error} />;
    if (!gameState || !playersState) return <ErrorScreen message="Could not load game data." />;
    
    const getMessageClassName = () => {
        if (lastWin > 0 || winCelebration === 'jackpot') return 'message-display win-message';
        if (message.includes('Not enough') || message.includes('place a bet')) return 'message-display error-message';
        return 'message-display';
    }
    
    const isWinningCell = (r_idx: number, c_idx: number) => {
        return winningCells.some(([r,c]) => r === r_idx && c === c_idx);
    }
    
    const ToastContainer = ({ toasts }: { toasts: Toast[] }) => (
        <div className="toast-container">
            {toasts.map(toast => (
                <div key={toast.id} className={`toast-notification toast-${toast.type}`}>
                    {toast.message}
                </div>
            ))}
        </div>
    );
    
    const rulesModal = (
        <>
            {isRulesModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content rules-modal-content">
                        <h2>How to Play Number Slots</h2>
                        <p>Welcome! Here's everything you need to know to become a pro.</p>

                        <h3>🚀 Quick Start Guide</h3>
                        <ol>
                            <li><strong>Pick a Slot:</strong> Choose an 'AVAILABLE' slot and get your secret 4-digit passcode. Keep it safe!</li>
                            <li><strong>Add Funds:</strong> Click the '+' by your Balance to add funds via GCash. An agent will approve it.</li>
                            <li><strong>Set Bet & Spin:</strong> Choose your bet amount, hit SPIN, and match numbers to win!</li>
                        </ol>

                        <h3>💰 Understanding Your Money</h3>
                        <ul>
                            <li><strong>Balance Wallet:</strong> This is for placing bets. All bets are taken from here.</li>
                            <li><strong>Winnings Wallet:</strong> All your prizes land here. You can't bet with this wallet directly.</li>
                            <li>After a win, click the <strong>"Withdraw"</strong> button to either:
                                <ul>
                                    <li><strong>Use Winnings to Play:</strong> Move them to your 'Balance'.</li>
                                    <li><strong>Withdraw to GCash:</strong> Cash out your prize money.</li>
                                </ul>
                            </li>
                        </ul>

                        <h3>🏆 How to Win</h3>
                        <ul>
                            <li>The game has <strong>8 paylines</strong> in total. Match 3 identical numbers on any line to win!</li>
                            <li><strong>Horizontal Match (x3):</strong> Prize is <strong>3 times</strong> your bet.</li>
                            <li><strong>Vertical Match (x2):</strong> Prize is <strong>2 times</strong> your bet.</li>
                            <li><strong>Diagonal Match (x1):</strong> Prize is <strong>1 time</strong> your bet.</li>
                            <li>Wins on multiple lines are added together for bigger prizes!</li>
                        </ul>

                        <h3>💎 Special Features & Jackpot</h3>
                        <ul>
                            <li><strong>Progressive Jackpot:</strong> Land <strong>7-7-7</strong> on the <strong>MIDDLE ROW</strong> to win the entire growing jackpot amount!</li>
                            <li><strong>Gamble Feature:</strong> After a regular win, you can risk your prize on a 50/50 coin flip to <strong>DOUBLE it</strong> or lose it all.</li>
                            <li><strong>Big & Mega Wins:</strong> Get a special celebration if your win is <strong>10x (Big)</strong> or <strong>25x (Mega)</strong> your bet!</li>
                        </ul>

                        <h3 style={{color: '#E53E3E'}}>⚠️ The 24-Hour Rule (IMPORTANT!)</h3>
                        <ul>
                          <li>A <strong>24-hour timer</strong> starts the moment you collect any winnings.</li>
                          <li>You must <strong>use or withdraw all your winnings</strong> before this timer runs out.</li>
                          <li><strong>Winnings not claimed within 24 hours may be FORFEITED by an agent.</strong> Don't let your prizes expire!</li>
                        </ul>

                        <h3>🔑 Account Security</h3>
                        <ul>
                            <li><strong>Your Passcode is Your Key:</strong> Don't share it. You need it to log back into your active slot.</li>
                            <li><strong>Forgot Passcode?:</strong> Use the link on the login screen to ask an agent for a reset.</li>
                        </ul>

                        <div className="modal-actions">
                            <button onClick={() => setIsRulesModalOpen(false)} className="bet-btn">Got It!</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );

    const featureModals = (
        <>
            {winCelebration && (
                 <div className="modal-overlay" onClick={() => {if(winCelebration !== 'jackpot') setWinCelebration(null)}}>
                    <div className={`win-celebration-modal ${winCelebration}`}>
                         <div className="win-celebration-content">
                             <h2>{winCelebration === 'jackpot' ? 'JACKPOT!' : (winCelebration === 'mega' ? 'MEGA WIN!' : 'BIG WIN!')}</h2>
                             <p>You Won ₱{Math.floor(lastWin > 0 ? lastWin : progressiveJackpot)}</p>
                             {winCelebration === 'jackpot' && <button onClick={() => setWinCelebration(null)} className="bet-btn" style={{marginTop: '1rem'}}>Awesome!</button>}
                         </div>
                    </div>
                </div>
            )}
            {isGambleModalOpen && (
                 <div className="modal-overlay">
                     <div className="modal-content">
                         <h2>All or Nothing!</h2>
                         <p>You won <strong>₱{gambleAmount}</strong>. Risk it for a chance to win <strong>₱{gambleAmount * 2}</strong>?</p>
                         <div className="modal-actions modal-actions-horizontal">
                            <button onClick={handleConfirmGamble} className="bet-btn reject-btn">
                                GO ALL IN
                            </button>
                             <button onClick={() => setIsGambleModalOpen(false)} className="bet-btn modal-btn-cancel">
                                Cancel
                             </button>
                         </div>
                     </div>
                 </div>
            )}
        </>
    );

    const withdrawalHistoryModal = (
        <>
            {isWithdrawalHistoryModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Withdrawal Status</h2>
                        <div className="requests-list">
                            {withdrawalRequests.filter(r => r.playerId === currentPlayerId).length > 0 ? (
                                withdrawalRequests
                                    .filter(r => r.playerId === currentPlayerId)
                                    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                                    .map(request => (
                                        <div key={request.timestamp} className="history-item">
                                            <div className="history-info">
                                                <span>Amount: <strong>₱{Math.floor(request.amount)}</strong></span>
                                                <span className="history-detail">GCash: {request.gcashNumber.slice(0, 4)}*******</span>
                                                <span className="history-detail">Date: {new Date(request.timestamp).toLocaleDateString()}</span>
                                            </div>
                                            <div className={`history-status status-${request.status}`}>
                                                {request.status === 'pending' ? 'Processing' : request.status === 'paid' ? 'Paid' : 'Rejected'}
                                            </div>
                                        </div>
                                    ))
                            ) : (
                                <p>No withdrawal history found.</p>
                            )}
                        </div>
                        <div className="modal-actions">
                            <button onClick={() => setIsWithdrawalHistoryModalOpen(false)} className="bet-btn">Close</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );

    const winningsModal = (
        <>
            {isWinningsModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content winnings-modal-content">
                        {winningsModalStep === 'options' && (
                            <>
                                <h2>Manage Your Winnings</h2>
                                <p>You have <strong>₱{Math.floor(totalWinnings)}</strong> in winnings. What would you like to do?</p>
                                <div className="modal-actions">
                                    <button onClick={handleUseWinnings} className="bet-btn confirm-payment-btn">Use Winnings to Play</button>
                                    <button onClick={handleInitiateWithdrawal} className="bet-btn">Withdraw via GCash</button>
                                    <button onClick={() => { setIsWinningsModalOpen(false); setIsWithdrawalHistoryModalOpen(true); }} className="bet-btn view-history-btn">View Withdrawal Status</button>
                                    <button onClick={() => setIsWinningsModalOpen(false)} className="bet-btn modal-btn-cancel">Cancel</button>
                                </div>
                            </>
                        )}
                        {winningsModalStep === 'select_amount' && (
                             <>
                                <h2>Select Withdrawal Amount</h2>
                                <p>You have <strong>₱{Math.floor(totalWinnings)}</strong> in winnings.</p>
                                <div className="withdraw-options">
                                    {[10, 20, 50, 100, 500, 1000].map(amount => (
                                        <button
                                            key={amount}
                                            className="bet-btn"
                                            disabled={totalWinnings < amount}
                                            onClick={() => handleSelectWithdrawalAmount(amount)}
                                        >
                                            ₱{amount}
                                        </button>
                                    ))}
                                    <button
                                        className="bet-btn max-bet-btn"
                                        onClick={() => handleSelectWithdrawalAmount(totalWinnings)}
                                    >
                                        Withdraw All
                                    </button>
                                </div>
                                <div className="modal-actions">
                                    <button onClick={() => setWinningsModalStep('options')} className="bet-btn modal-btn-cancel">Back</button>
                                </div>
                            </>
                        )}
                        {winningsModalStep === 'withdraw' && (
                            <>
                                <h2>Withdraw Winnings</h2>
                                <p>Enter your GCash number to withdraw <strong>₱{Math.floor(withdrawalAmount || 0)}</strong>. An agent will process your request.</p>
                                <div className="withdraw-form">
                                    <input
                                        type="tel"
                                        className="ref-input"
                                        placeholder="09XXXXXXXXX"
                                        maxLength={11}
                                        value={gcashNumberInput}
                                        onChange={(e) => setGcashNumberInput(e.target.value.replace(/[^0-9]/g, ''))}
                                        onKeyPress={(e) => e.key === 'Enter' && handleConfirmWithdrawal()}
                                    />
                                    {gcashNumberError && <div className="error-message agent-error">{gcashNumberError}</div>}
                                </div>
                                <div className="modal-actions modal-actions-horizontal">
                                    <button onClick={handleConfirmWithdrawal} className="bet-btn confirm-payment-btn">Confirm</button>
                                    <button onClick={() => setWinningsModalStep('select_amount')} className="bet-btn modal-btn-cancel">Back</button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}
             {isForfeitureWarningModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Withdrawal Warning</h2>
                        <p className="passcode-warning forfeiture-warning">
                            You are about to make a partial withdrawal. Any winnings left in your account for more than <strong>24 hours</strong> may be forfeited.
                        </p>
                        <p>Do you wish to continue?</p>
                        <div className="modal-actions modal-actions-horizontal">
                            <button onClick={handleConfirmPartialWithdrawal} className="bet-btn confirm-payment-btn">Continue</button>
                            <button onClick={handleCancelPartialWithdrawal} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );

    const playerChatModal = (
        <>
        {isChatModalOpen && currentPlayer && (
            <div className="modal-overlay">
                <div className="modal-content chat-modal-content">
                    <h2>Chat with Agent</h2>
                    <div className="chat-messages" ref={playerChatBodyRef}>
                        {currentPlayer.messages.length === 0 ? (
                            <p className="chat-empty-message">No messages yet. Say hi!</p>
                        ) : (
                            currentPlayer.messages.map((msg, index) => (
                                <div key={index} className={`chat-message ${msg.sender} ${msg.sender === 'player' ? 'self' : ''}`}>
                                    <div className="chat-message-bubble">
                                        <span className="chat-message-text">{msg.text}</span>
                                        <span className="chat-message-time">{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                    <div className="chat-input-area">
                        <input
                            type="text"
                            className="ref-input"
                            placeholder="Type your message..."
                            value={playerChatInput}
                            onChange={(e) => setPlayerChatInput(e.target.value)}
                            onKeyPress={(e) => e.key === 'Enter' && handlePlayerSendMessage()}
                        />
                        <button onClick={handlePlayerSendMessage} className="bet-btn send-btn">Send</button>
                    </div>
                    <div className="modal-actions">
                        <button onClick={() => setIsChatModalOpen(false)} className="bet-btn modal-btn-cancel">Close</button>
                    </div>
                </div>
            </div>
        )}
        </>
    );
    
    const playerGeneralChatModal = (
        <>
            {isGeneralChatModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content chat-modal-content">
                        <h2>General Chat</h2>
                        <div className="chat-messages" ref={generalChatBodyRef}>
                            {generalChat.length === 0 ? (
                                <p className="chat-empty-message">No messages yet. Be the first to say something!</p>
                            ) : (
                                generalChat.map((msg, index) => (
                                    <div key={index} className={`chat-message ${getSenderTypeAndSelfStatus(msg.sender, currentPlayerId)}`}>
                                        <div className="chat-message-bubble">
                                            <span className="chat-sender-name">{msg.sender}</span>
                                            <span className="chat-message-text">{msg.text}</span>
                                            <span className="chat-message-time">{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                        <div className="chat-input-area">
                            <input
                                type="text"
                                className="ref-input"
                                placeholder="Type a message..."
                                value={playerGeneralChatInput}
                                onChange={(e) => setPlayerGeneralChatInput(e.target.value)}
                                onKeyPress={(e) => e.key === 'Enter' && handlePlayerSendGeneralMessage()}
                            />
                            <button onClick={handlePlayerSendGeneralMessage} className="bet-btn send-btn">Send</button>
                        </div>
                        <div className="modal-actions">
                            <button onClick={() => setIsGeneralChatModalOpen(false)} className="bet-btn modal-btn-cancel">Close</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );

    const passcodeModals = (
        <>
           {isNewPasscodeModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Your New Passcode</h2>
                        <p className="passcode-warning">Save this passcode! You'll need it to log in next time.</p>
                        <div className="passcode-display">{generatedPasscode}</div>
                        <div className="modal-actions modal-actions-horizontal">
                             <button onClick={handleNewPasscodeContinue} className="bet-btn confirm-payment-btn">I've Saved It</button>
                             <button onClick={handleNewPasscodeCancel} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
           )}
           {isPasscodeModalOpen && (
                 <div className="modal-overlay">
                    <div className="modal-content passcode-modal">
                        {!isForgotPasswordMode ? (
                           <>
                                <h2>Enter Passcode for {selectedPlayerForLogin}</h2>
                                <input
                                    type="tel" pattern="[0-9]*" maxLength={4}
                                    className="ref-input passcode-input" placeholder="4-digit passcode"
                                    value={passcodeInput} onChange={(e) => setPasscodeInput(e.target.value.replace(/[^0-9]/g, ''))}
                                    onKeyPress={(e) => e.key === 'Enter' && handlePasscodeLogin()}
                                />
                                {passcodeError && <div className="error-message agent-error">{passcodeError}</div>}
                                <div className="modal-actions">
                                    <button onClick={handlePasscodeLogin} className="bet-btn">Login</button>
                                    <button onClick={() => setIsPasscodeModalOpen(false)} className="bet-btn modal-btn-cancel">Cancel</button>
                                </div>
                                <button onClick={handleForgotPasswordClick} className="forgot-passcode-btn">Forgot Passcode?</button>
                           </>
                        ) : (
                            <>
                                <h2>Reset Passcode</h2>
                                <p>Enter your 11-digit mobile number. The reset passcode will be sent after agent approval.</p>
                                <input
                                    type="tel"
                                    className="ref-input"
                                    placeholder="e.g., 09123456789"
                                    maxLength={11}
                                    value={mobileNumberInput}
                                    onChange={(e) => setMobileNumberInput(e.target.value.replace(/[^0-9]/g, ''))}
                                    onKeyPress={(e) => e.key === 'Enter' && handleRequestReset()}
                                />
                                {mobileNumberError && <div className="error-message agent-error">{mobileNumberError}</div>}
                                <div className="modal-actions">
                                    <button onClick={handleRequestReset} className="bet-btn">Request Reset</button>
                                    <button onClick={() => setIsForgotPasswordMode(false)} className="bet-btn modal-btn-cancel">Back to Login</button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
           )}
        </>
    );

    const nicknameModal = (
        <>
        {isNicknameModalOpen && (
            <div className="modal-overlay">
                <div className="modal-content">
                    <h2>Choose a Nickname</h2>
                    <p>Enter a nickname to join the general chat.</p>
                    <input
                        type="text"
                        className="ref-input"
                        placeholder="Your nickname"
                        maxLength={20}
                        value={nicknameInput}
                        onChange={(e) => setNicknameInput(e.target.value)}
                        onKeyPress={(e) => e.key === 'Enter' && handleSetNickname()}
                    />
                    {nicknameError && <div className="error-message agent-error">{nicknameError}</div>}
                    <div className="modal-actions">
                        <button onClick={handleSetNickname} className="bet-btn confirm-payment-btn">Set & Chat</button>
                        <button onClick={() => { setIsNicknameModalOpen(false); setNicknameError(''); }} className="bet-btn modal-btn-cancel">Cancel</button>
                    </div>
                </div>
            </div>
        )}
        </>
    );
    
    const agentProfitDashboard = () => {
        if (!playersState) return null;

        const { totalBets, totalWinnings } = Object.values(playersState).reduce(
            (acc, player) => {
                acc.totalBets += player.totalBetsSoFar || 0;
                acc.totalWinnings += player.totalWinningsSoFar || 0;
                return acc;
            },
            { totalBets: 0, totalWinnings: 0 }
        );
        const netProfit = totalBets - totalWinnings;

        return (
            <div className="profit-dashboard">
                <h3 className="requests-section-header">Agent Profit Dashboard</h3>
                <div className="profit-metrics-grid">
                    <div className="profit-metric revenue">
                        <span>Total Bets (Revenue)</span>
                        <strong>₱{Math.floor(totalBets)}</strong>
                    </div>
                    <div className="profit-metric payout">
                        <span>Total Payouts (Expenses)</span>
                        <strong>₱{Math.floor(totalWinnings)}</strong>
                    </div>
                    <div className={`profit-metric ${netProfit >= 0 ? 'net-profit' : 'net-deficit'}`}>
                        <span>{netProfit >= 0 ? 'Net Profit' : 'Net Deficit'}</span>
                        <strong>₱{Math.floor(Math.abs(netProfit))}</strong>
                    </div>
                </div>
            </div>
        );
    };

    const agentModals = (
        <>
            {isAgentLoginModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Agent Login</h2>
                        <input
                            type="password"
                            className="ref-input"
                            placeholder="Enter password"
                            value={agentPasswordInput}
                            onChange={(e) => setAgentPasswordInput(e.target.value)}
                            onKeyPress={(e) => e.key === 'Enter' && handleAgentLogin()}
                        />
                        {agentLoginError && <div className="error-message agent-error">{agentLoginError}</div>}
                        <div className="modal-actions modal-actions-horizontal">
                            <button onClick={handleAgentLogin} className="bet-btn">Login</button>
                            <button onClick={() => setIsAgentLoginModalOpen(false)} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
            {isAgentPanelOpen && (
                <div className="modal-overlay">
                    <div className="modal-content agent-panel">
                        <h2>Agent Panel {gameState.isAiModeActive && <span className="ai-active-badge">AI ACTIVE</span>}</h2>
                        
                        <div className={`ai-control-banner ${gameState.isAiModeActive ? 'active' : 'inactive'}`}>
                            {gameState.isAiModeActive ? (
                                <>
                                    <p>AI is currently managing player win rates to optimize for engagement and profit.</p>
                                    <button onClick={handleDisableAi} className="request-btn reject-btn">Disable AI</button>
                                </>
                            ) : (
                                <>
                                    <p>AI is currently disabled. Win rates are being controlled manually.</p>
                                    <button onClick={handleEnableAi} className="request-btn approve-btn">Enable AI</button>
                                </>
                            )}
                        </div>

                        <div className="agent-panel-nav">
                            <button className={`agent-panel-nav-btn nav-dashboard ${agentPanelView === 'dashboard' ? 'active' : ''}`} onClick={() => setAgentPanelView('dashboard')}>
                                Dashboard
                            </button>
                            <button className={`agent-panel-nav-btn nav-funds ${agentPanelView === 'funds' ? 'active' : ''}`} onClick={() => setAgentPanelView('funds')}>
                                Funds
                                {pendingRequests.length > 0 && <span className="nav-badge"></span>}
                            </button>
                            <button className={`agent-panel-nav-btn nav-withdrawals ${agentPanelView === 'withdrawals' ? 'active' : ''}`} onClick={() => setAgentPanelView('withdrawals')}>
                                Withdrawals
                                {withdrawalRequests.filter(r => r.status === 'pending').length > 0 && <span className="nav-badge"></span>}
                            </button>
                            <button className={`agent-panel-nav-btn nav-resets ${agentPanelView === 'resets' ? 'active' : ''}`} onClick={() => setAgentPanelView('resets')}>
                                Resets
                                {passcodeResetRequests.length > 0 && <span className="nav-badge"></span>}
                            </button>
                            <button className={`agent-panel-nav-btn nav-chat ${agentPanelView === 'chat' ? 'active' : ''}`} onClick={() => setAgentPanelView('chat')}>
                                Private
                                {playersState && Object.values(playersState).some(p => p.hasUnreadPlayerMessages) && <span className="nav-badge"></span>}
                            </button>
                            <button className={`agent-panel-nav-btn nav-general-chat ${agentPanelView === 'general_chat' ? 'active' : ''}`} onClick={() => setAgentPanelView('general_chat')}>
                                General
                            </button>
                        </div>
                        
                        <div className="agent-panel-content-area">
                            {agentPanelView === 'dashboard' && (
                                <div className="agent-panel-section">
                                    {agentProfitDashboard()}
                                     <div className="agent-panel-section" style={{marginBottom: '1rem'}}>
                                        <h3 className="requests-section-header">Global Settings & Announcements</h3>
                                        <div className="dashboard-item">
                                            <div className="dashboard-item-row">
                                                <span className="dashboard-item-label">Global Jackpot Chance</span>
                                                <div className="win-prob-control">
                                                    <select
                                                        className="win-prob-select"
                                                        value={gameState?.jackpotWinProbability ?? 0.05}
                                                        onChange={handleJackpotWinProbabilityChange}
                                                    >
                                                        <option value={0}>0%</option>
                                                        <option value={0.05}>5%</option>
                                                        <option value={0.10}>10%</option>
                                                        <option value={0.15}>15%</option>
                                                        <option value={0.20}>20%</option>
                                                        <option value={0.30}>30%</option>
                                                        <option value={0.40}>40%</option>
                                                        <option value={0.50}>50%</option>
                                                    </select>
                                                </div>
                                            </div>
                                        </div>
                                         <div className="dashboard-item">
                                            <div className="dashboard-item-row">
                                                <span className="dashboard-item-label">Jackpot Winner Annc.</span>
                                                <button
                                                    onClick={handleClearWinnerAnnouncement}
                                                    className="request-btn reject-btn"
                                                    disabled={!gameState.lastJackpotWinner}
                                                >
                                                    Clear
                                                </button>
                                            </div>
                                        </div>
                                        <div className="dashboard-item">
                                            <div className="dashboard-item-row" style={{flexDirection: 'column', alignItems: 'stretch', gap: '0.5rem'}}>
                                                <span className="dashboard-item-label" style={{textAlign: 'left', width: '100%'}}>Lobby Announcement</span>
                                                <textarea
                                                    className="ref-input"
                                                    placeholder="Create a custom announcement for the lobby..."
                                                    rows={3}
                                                    value={lobbyAnnouncementInput}
                                                    onChange={(e) => setLobbyAnnouncementInput(e.target.value)}
                                                />
                                                <div className="request-actions">
                                                    <button onClick={handleSetLobbyAnnouncement} className="request-btn approve-btn" disabled={!lobbyAnnouncementInput.trim()}>Set Annc.</button>
                                                    <button onClick={handleClearLobbyAnnouncement} className="request-btn reject-btn" disabled={!gameState.lobbyAnnouncement}>Clear Annc.</button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                    <h3 className="requests-section-header">Player Dashboard</h3>
                                    <div className="dashboard-list">
                                        {Object.values(playersState).map(player => {
                                            const timerValue = timers[player.id] || 'N/A';
                                            const isForfeitable = timerValue === 'Ready to Forfeit';
                                            const isTimerActive = timerValue !== 'N/A' && !isForfeitable;
                                            let timerClass = 'forfeiture-timer';
                                            if (isTimerActive) {
                                            const hoursLeft = parseInt(timerValue.split(':')[0], 10);
                                            if(hoursLeft < 1) timerClass += ' critical';
                                            else if (hoursLeft < 6) timerClass += ' warning';
                                            }


                                            return (
                                                <div key={player.id} className="dashboard-item">
                                                    <div className="dashboard-item-row dashboard-item-title">
                                                        <span className="dashboard-item-label">{player.id}</span>
                                                        <span className={`agent-player-status ${player.isActive ? 'agent-status-active' : 'agent-status-inactive'}`}>{player.isActive ? 'Active' : 'Inactive'}</span>
                                                    </div>
                                                    <div className="dashboard-item-row">
                                                        <span className="dashboard-item-label">Balance</span>
                                                        <span className="player-balance">₱{Math.floor(player.balance)}</span>
                                                    </div>
                                                     <div className="dashboard-item-row">
                                                        <span className="dashboard-item-label">Direct Credit</span>
                                                        <div className="direct-credit-controls">
                                                            <input
                                                                type="text"
                                                                className="ref-input credit-amount-input"
                                                                placeholder="Amt"
                                                                value={directCreditAmounts[player.id] || ''}
                                                                onChange={(e) => handleDirectCreditAmountChange(player.id, e.target.value)}
                                                            />
                                                            <button className="request-btn approve-btn" onClick={() => handleDirectCredit(player.id)} disabled={!directCreditAmounts[player.id]}>
                                                                Credit
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <div className="dashboard-item-row">
                                                        <span className="dashboard-item-label">Winnings</span>
                                                        <span className="player-winnings">₱{Math.floor(player.totalWinnings)}</span>
                                                    </div>
                                                    <div className="dashboard-item-row">
                                                        <span className="dashboard-item-label">Forfeiture Timer</span>
                                                        <div className="forfeiture-controls">
                                                            <span className={timerClass}>{timerValue}</span>
                                                            <button
                                                                className="request-btn forfeit-btn"
                                                                onClick={() => handleOpenForfeitConfirmation(player.id)}
                                                                disabled={!isForfeitable}
                                                            >
                                                                Forfeit
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <div className="dashboard-item-row">
                                                        <span className="dashboard-item-label">Win Rate</span>
                                                        <div className="win-prob-control">
                                                            <select
                                                                className="win-prob-select"
                                                                value={player.winProbability}
                                                                onChange={(e) => handleWinProbabilityChange(player.id, e.target.value)}
                                                                disabled={gameState.isAiModeActive}
                                                            >
                                                                <option value={0.05}>5%</option>
                                                                <option value={0.1}>10%</option>
                                                                <option value={0.15}>15%</option>
                                                                <option value={0.2}>20%</option>
                                                                <option value={0.25}>25%</option>
                                                                <option value={0.3}>30%</option>
                                                                <option value={0.4}>40%</option>
                                                                <option value={0.5}>50%</option>
                                                                <option value={1}>100%</option>
                                                            </select>
                                                        </div>
                                                    </div>
                                                    <div className="dashboard-actions">
                                                        <button
                                                            className={`request-btn toggle-status-btn ${player.isActive ? 'set-available' : 'set-active'}`}
                                                            onClick={() => handleTogglePlayerStatus(player.id)}
                                                        >
                                                            {player.isActive ? 'Set Inactive' : 'Set Active'}
                                                        </button>
                                                         <button
                                                            className="request-btn clear-history-btn"
                                                            onClick={() => handleOpenClearHistoryConfirmation(player.id)}
                                                        >
                                                            Clear History
                                                        </button>
                                                        <button
                                                            className="request-btn reset-player-btn"
                                                            onClick={() => handleOpenResetConfirmation(player.id)}
                                                        >
                                                            Reset Player
                                                        </button>
                                                    </div>
                                                </div>
                                            )
                                        })}
                                    </div>
                                </div>
                            )}

                            {agentPanelView === 'funds' && (
                                <div className="agent-panel-section">
                                    <h3 className="requests-section-header">Pending Fund Requests ({pendingRequests.length})</h3>
                                    <div className="requests-list">
                                        {pendingRequests.length > 0 ? (
                                            pendingRequests.map(request => (
                                                <div key={request.ref} className="request-item">
                                                    <div className="request-info">
                                                        <span className="request-player-id">{request.playerId}</span>
                                                        <span className="request-ref">Ref#: {request.ref}</span>
                                                    </div>
                                                    <div className="request-actions">
                                                        <input
                                                            type="text"
                                                            className="ref-input credit-amount-input"
                                                            placeholder="Amount"
                                                            value={creditAmounts[request.ref] || ''}
                                                            onChange={(e) => handleCreditAmountChange(request.ref, e.target.value)}
                                                        />
                                                        <button className="request-btn approve-btn" onClick={() => handleCredit(request)} disabled={!creditAmounts[request.ref]}>Credit</button>
                                                        <button className="request-btn reject-btn" onClick={() => handleReject(request)}>Reject</button>
                                                    </div>
                                                </div>
                                            ))
                                        ) : (
                                            <p>No pending fund requests.</p>
                                        )}
                                    </div>
                                </div>
                            )}

                             {agentPanelView === 'withdrawals' && (
                                <div className="agent-panel-section">
                                    <h3 className="requests-section-header">Withdrawal Requests ({withdrawalRequests.filter(r => r.status === 'pending').length} Pending)</h3>
                                    <div className="requests-list">
                                        {withdrawalRequests.length > 0 ? (
                                            withdrawalRequests
                                                .sort((a,b) => (a.status === 'pending' ? -1 : 1) - (b.status === 'pending' ? -1 : 1) || new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                                                .map(request => (
                                                <div key={request.timestamp} className={`request-item status-${request.status}`}>
                                                    <div className="request-info withdrawal-info">
                                                        <div className="withdrawal-header">
                                                            <span className="request-player-id">{request.playerId}</span>
                                                            <div className={`history-status status-${request.status}`}>{request.status}</div>
                                                        </div>
                                                        <div className="withdrawal-details">
                                                            <div className="detail-item">
                                                                <span>Amount</span>
                                                                <strong>₱{Math.floor(request.amount)}</strong>
                                                            </div>
                                                            <div className="detail-item">
                                                                <span>GCash #</span>
                                                                <strong>{request.gcashNumber}</strong>
                                                            </div>
                                                            <div className="detail-item">
                                                                <span>Date</span>
                                                                <strong>{new Date(request.timestamp).toLocaleDateString()}</strong>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    {request.status === 'pending' && (
                                                        <div className="request-actions">
                                                            <button className="request-btn approve-btn" onClick={() => handleApproveWithdrawal(request)}>Approve</button>
                                                            <button className="request-btn reject-btn" onClick={() => handleRejectWithdrawal(request)}>Reject</button>
                                                        </div>
                                                    )}
                                                </div>
                                            ))
                                        ) : (
                                            <p>No withdrawal requests found.</p>
                                        )}
                                    </div>
                                </div>
                            )}

                             {agentPanelView === 'resets' && (
                                <div className="agent-panel-section">
                                    <h3 className="requests-section-header">Passcode Reset Requests ({passcodeResetRequests.length})</h3>
                                    {newlyResetPasscode && (
                                        <p className="passcode-warning">Passcode for <strong>{newlyResetPasscode.playerId}</strong> has been set to <strong>{newlyResetPasscode.passcode}</strong>. You may now inform the player.</p>
                                    )}
                                    <div className="requests-list">
                                        {passcodeResetRequests.length > 0 ? (
                                            passcodeResetRequests.map(request => (
                                                <div key={request.playerId} className="request-item">
                                                    <div className="request-info">
                                                        <span className="request-player-id">{request.playerId}</span>
                                                        <span className="request-ref">Mobile: {request.mobileNumber}</span>
                                                        {request.newPasscode && (
                                                            <p className="request-ref" style={{ color: '#F6E05E', fontWeight: 'bold', margin: '0.25rem 0 0 0' }}>
                                                                New Passcode: {request.newPasscode}
                                                            </p>
                                                        )}
                                                    </div>
                                                    <div className="request-actions">
                                                        {request.newPasscode ? (
                                                            <>
                                                                <button className="request-btn approve-btn" onClick={() => handleCompletePasscodeReset(request)}>Done</button>
                                                                <button className="request-btn reject-btn" onClick={() => handleDeletePasscodeReset(request.playerId)}>Delete</button>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <button className="request-btn reset-btn" onClick={() => handleGeneratePasscodeForReset(request.playerId)}>Generate</button>
                                                                <button className="request-btn reject-btn" onClick={() => handleDeletePasscodeReset(request.playerId)}>Delete</button>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                            ))
                                        ) : (
                                            <p>No pending passcode reset requests.</p>
                                        )}
                                    </div>
                                </div>
                            )}

                             {agentPanelView === 'chat' && (
                                <div className="agent-chat-container">
                                    <div className="agent-chat-player-list">
                                        {Object.values(playersState).map(player => (
                                            <button key={player.id} className={`agent-chat-player-item ${activeAgentChatId === player.id ? 'active' : ''}`} onClick={() => handleSelectAgentChat(player.id)}>
                                                {player.id}
                                                {player.hasUnreadPlayerMessages && <span className="nav-badge"></span>}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="agent-chat-window">
                                        {activeAgentChat ? (
                                             <>
                                                <div className="chat-messages" ref={agentChatBodyRef}>
                                                    {activeAgentChat.messages.map((msg, index) => (
                                                         <div key={index} className={`chat-message ${msg.sender} ${msg.sender === 'agent' ? 'self' : ''}`}>
                                                            <div className="chat-message-bubble">
                                                                <span className="chat-message-text">{msg.text}</span>
                                                                <span className="chat-message-time">{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                                <div className="chat-input-area">
                                                    <input
                                                        type="text"
                                                        className="ref-input"
                                                        placeholder={`Message ${activeAgentChat.id}...`}
                                                        value={agentChatInputs[activeAgentChat.id] || ''}
                                                        onChange={(e) => handleAgentChatInputChange(e.target.value)}
                                                        onKeyPress={(e) => e.key === 'Enter' && handleAgentSendMessage()}
                                                    />
                                                    <button onClick={handleAgentSendMessage} className="bet-btn send-btn">Send</button>
                                                </div>
                                             </>
                                        ) : (
                                            <div className="agent-chat-placeholder">
                                                <p>Select a player to start chatting.</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                             {agentPanelView === 'general_chat' && (
                                <div className="agent-panel-section">
                                    <div className="requests-section-header-container">
                                        <h3 className="requests-section-header">General Chat</h3>
                                        <button className="request-btn reject-btn" onClick={handleOpenClearChatConfirmation}>
                                            Clear Chat
                                        </button>
                                    </div>
                                    <div className="general-chat-window">
                                        <div className="chat-messages" ref={generalChatBodyRef} style={{minHeight: '35vh'}}>
                                            {generalChat.length > 0 ? (
                                                generalChat.map((msg, index) => (
                                                    <div key={index} className={`chat-message ${getSenderTypeAndSelfStatus(msg.sender, 'Agent')}`}>
                                                        <div className="chat-message-bubble">
                                                            <span className="chat-sender-name">{msg.sender}</span>
                                                            <span className="chat-message-text">{msg.text}</span>
                                                            <span className="chat-message-time">{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                                        </div>
                                                    </div>
                                                ))
                                            ) : (
                                                <p className="chat-empty-message">No messages in general chat yet.</p>
                                            )}
                                        </div>
                                        <div className="chat-input-area">
                                            <input
                                                type="text"
                                                className="ref-input"
                                                placeholder="Type a message to general chat..."
                                                value={agentGeneralChatInput}
                                                onChange={(e) => setAgentGeneralChatInput(e.target.value)}
                                                onKeyPress={(e) => e.key === 'Enter' && handleAgentSendGeneralMessage()}
                                            />
                                            <button onClick={handleAgentSendGeneralMessage} className="bet-btn send-btn">Send</button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                        <div className="modal-actions">
                            <button onClick={() => setIsAgentPanelOpen(false)} className="bet-btn modal-btn-cancel">Close Panel</button>
                        </div>
                    </div>
                </div>
            )}
             {playerToReset && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Confirm Player Reset</h2>
                        <p>Are you sure you want to completely reset <strong>{playerToReset}</strong>? This will clear their balance, winnings, passcode, and chat history. This action cannot be undone.</p>
                        <div className="modal-actions modal-actions-horizontal">
                            <button onClick={handleConfirmResetPlayer} className="bet-btn reject-btn">Confirm Reset</button>
                            <button onClick={handleCancelReset} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
            {playerToForfeit && (
                 <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Confirm Winnings Forfeiture</h2>
                        <p>Are you sure you want to forfeit all winnings for <strong>{playerToForfeit}</strong>? This will set their winnings to zero.</p>
                        <div className="modal-actions modal-actions-horizontal">
                            <button onClick={handleConfirmForfeitWinnings} className="bet-btn reject-btn">Confirm Forfeit</button>
                            <button onClick={() => setPlayerToForfeit(null)} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                 </div>
            )}
            {playerToClearHistory && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Confirm Clear History</h2>
                        <p>Are you sure you want to clear the withdrawal history for <strong>{playerToClearHistory}</strong>? This will remove all their past withdrawal records but will not affect their current balance or winnings.</p>
                        <div className="modal-actions modal-actions-horizontal">
                            <button onClick={handleConfirmClearHistory} className="bet-btn reject-btn">Confirm Clear</button>
                            <button onClick={handleCancelClearHistory} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
            {isClearChatConfirmModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Confirm Clear General Chat</h2>
                        <p>Are you sure you want to clear the entire general chat history for everyone? This action cannot be undone.</p>
                        <div className="modal-actions modal-actions-horizontal">
                            <button onClick={handleConfirmClearGeneralChat} className="bet-btn reject-btn">Confirm Clear</button>
                            <button onClick={handleCancelClearGeneralChat} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );

    const addFundsModal = (
        <>
            {isAddFundsModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Add Funds</h2>
                        <p>Send your payment via GCash to the number below, then enter the transaction reference number to confirm.</p>
                        <div className="number-container">
                            <span className="number-text">09161517995</span>
                            <button onClick={handleCopy} className="copy-btn">{copyButtonText}</button>
                        </div>
                        <input
                            type="text"
                            className="ref-input"
                            placeholder="Enter GCash reference number"
                            value={transactionRef}
                            onChange={(e) => setTransactionRef(e.target.value)}
                        />
                        {verificationMessage && <div className="verification-message">{verificationMessage}</div>}
                        <div className="modal-actions modal-actions-horizontal">
                            <button onClick={handleConfirmPayment} className="bet-btn confirm-payment-btn" disabled={isVerifying || !transactionRef}>
                                {isVerifying ? 'Verifying...' : 'Confirm Payment'}
                            </button>
                            <button onClick={() => setIsAddFundsModalOpen(false)} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
    
    // --- LOBBY RENDER ---
    if (!currentPlayerId) {
        return (
            <>
                <div className="player-selection-container">
                    <img src="https://i.imgur.com/7VAQAlN.png" alt="LUCKY777 Logo" className="logo-image" />
                    
                    <div className="jackpot-display-lobby">
                        <span>Progressive Jackpot</span>
                        <span className="jackpot-amount-lobby">₱{Math.floor(progressiveJackpot)}</span>
                    </div>

                    {gameState.lastJackpotWinner && (
                        <div className="jackpot-winner-announcement">
                            🎉 <strong>{gameState.lastJackpotWinner}</strong> just won the ₱{Math.floor(gameState.lastJackpotAmount || 0)} jackpot! 🎉
                        </div>
                    )}
                    
                    {gameState.lobbyAnnouncement && (
                        <div className="lobby-custom-announcement">
                            {gameState.lobbyAnnouncement}
                        </div>
                    )}

                    {lobbyMessage && <div className="lobby-message">{lobbyMessage}</div>}

                    <div className="player-selection-grid">
                         {Object.values(playersState).map((player) => {
                            const isActive = player.isActive;
                            return (
                                <button
                                    key={player.id}
                                    className={`player-btn ${isActive ? 'active' : ''}`}
                                    onClick={() => handlePlayerSelect(player.id)}
                                    disabled={false} // All slots are always selectable now
                                >
                                    <div className="player-btn-content">
                                        <span className="player-btn-id">{player.id}</span>
                                        <span className={`player-status ${isActive ? 'status-active' : 'status-available'}`}>
                                            {isActive ? 'In Use - Click to Login' : 'Available'}
                                        </span>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                    
                    {allSlotsActive && (
                        <div className="all-slots-full-message">
                            <p>All slots are currently active. You can log into any active slot using its passcode.</p>
                        </div>
                    )}

                    <div className="lobby-chat-container">
                        <div className="chat-messages" ref={lobbyChatBodyRef}>
                            {generalChat.length === 0 ? (
                                <p className="chat-empty-message">Chat is quiet... say something!</p>
                            ) : (
                                generalChat.map((msg, index) => (
                                    <div key={index} className={`chat-message ${getSenderTypeAndSelfStatus(msg.sender, guestNickname)}`}>
                                        <div className="chat-message-bubble">
                                            <span className="chat-sender-name">{msg.sender}</span>
                                            <span className="chat-message-text">{msg.text}</span>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                        <div className="chat-input-area">
                            <input
                                type="text"
                                className="ref-input"
                                placeholder={guestNickname ? `Chat as ${guestNickname}...` : "Set a nickname to chat..."}
                                value={lobbyChatInput}
                                onChange={(e) => setLobbyChatInput(e.target.value)}
                                onKeyPress={(e) => e.key === 'Enter' && handleLobbySendMessage()}
                                readOnly={!guestNickname}
                                onClick={() => !guestNickname && setIsNicknameModalOpen(true)}
                            />
                            <button onClick={handleLobbySendMessage} className="bet-btn send-btn" disabled={!guestNickname}>Send</button>
                        </div>
                    </div>


                    <div className="agent-section">
                        <button className="rules-btn" onClick={() => setIsRulesModalOpen(true)}>Game Rules</button>
                        <button className="agent-btn" onClick={openAgentLoginModal}>Agent Login</button>
                    </div>
                </div>
                {passcodeModals}
                {isAgentLoginModalOpen && agentModals}
                {isRulesModalOpen && rulesModal}
                {nicknameModal}
                <ToastContainer toasts={toasts} />
            </>
        )
    }

    // --- GAME RENDER ---
    return (
        <>
            <div className="game-container">
                {isUpdating && <div className="updating-overlay"></div>}
                <div className="game-header">
                    <img src="https://i.imgur.com/7VAQAlN.png" alt="LUCKY777" className="game-header-logo" />
                    <div className="player-info">{currentPlayerId}</div>
                </div>

                <div className="jackpot-display">
                    <span>Progressive Jackpot</span>
                    <span className="jackpot-amount">₱{Math.floor(progressiveJackpot)}</span>
                </div>

                <div className="info-display">
                    <div className="info-box">
                         <span>Balance</span>
                         <div className={`balance-box ${shakeBalance ? 'shake' : ''}`}>
                             <span>₱{Math.floor(balance)}</span>
                             <button className="add-funds-btn" onClick={openAddFundsModal} aria-label="Add Funds">+</button>
                         </div>
                    </div>
                    <div className="info-box">
                        <span>Winnings</span>
                        <div className="winnings-box">
                            <span className="total-winnings-amount">₱{Math.floor(totalWinnings)}</span>
                            <button className="manage-winnings-btn" onClick={openWinningsFlow} disabled={totalWinnings <= 0 && pendingWithdrawalAmount <= 0}>
                                {pendingWithdrawalAmount > 0 ? 'Status' : 'Manage'}
                            </button>
                        </div>
                         {pendingWithdrawalAmount > 0 && <span className="winnings-status-message">₱{Math.floor(pendingWithdrawalAmount)} pending...</span>}
                    </div>
                    <div className="info-box">
                        <span>Current Bet</span>
                        <span className="bet-amount">₱{currentBet || 0}</span>
                    </div>
                    <div className="info-box">
                        <span>Last Win</span>
                        <span className="last-win-amount">₱{Math.floor(lastWin)}</span>
                    </div>
                </div>

                <div className="slot-grid">
                    {grid.map((row, r_idx) =>
                        row.map((cell, c_idx) => (
                            <div key={`${r_idx}-${c_idx}`} className={`slot-cell ${spinning ? 'spinning' : ''} ${isWinningCell(r_idx, c_idx) ? 'win' : ''}`}>
                                {spinning ? '?' : cell}
                            </div>
                        ))
                    )}
                </div>
                
                 <div className={getMessageClassName()}>
                    {lastWin > 0 ? (
                        <div className="action-buttons">
                           <button className="gamble-btn-action" onClick={handleGamble}>Gamble (2x)</button>
                           <button className="collect-btn-action" onClick={handleCollect}>Collect</button>
                        </div>
                    ) : (
                        message
                    )}
                </div>

                <div className="controls">
                    <h3 className="bet-label">Select Your Bet</h3>
                    <div className="bet-controls">
                        {[5, 10, 20, 50, 100, 500].map(amount => (
                            <button
                                key={amount}
                                className={`bet-btn ${currentBet === amount ? 'active' : ''}`}
                                onClick={() => handleBetSelect(amount)}
                                disabled={spinning || balance < amount || lastWin > 0}
                            >
                                ₱{amount}
                            </button>
                        ))}
                        <button
                            className="bet-btn max-bet-btn"
                            onClick={handleMaxBet}
                            disabled={spinning || balance <= 0 || lastWin > 0}
                        >
                            Max
                        </button>
                    </div>
                    <div className="action-buttons">
                        <button
                            className="spin-btn"
                            onClick={handleSpin}
                            disabled={spinning || !currentBet || balance < currentBet || lastWin > 0}
                        >
                            {spinning ? 'Spinning...' : 'SPIN'}
                        </button>
                    </div>
                </div>

                <div className="footer-actions">
                     <button
                        className="chat-btn"
                        onClick={openChatModal}
                    >
                        Agent Chat
                        {currentPlayer.hasUnreadAgentMessages && <span className="notification-dot"></span>}
                    </button>
                    <button
                        className="chat-btn"
                        onClick={openGeneralChatModal}
                    >
                        General Chat
                    </button>
                    <button className="back-btn" onClick={handleBackToLobby}>Back to Lobby</button>
                </div>
                 <div className="game-footer-agent">
                    <button className="rules-btn" onClick={() => setIsRulesModalOpen(true)}>Game Rules</button>
                    <button className="agent-btn" onClick={openAgentLoginModal}>Agent Login</button>
                </div>

            </div>
            
            {addFundsModal}
            {rulesModal}
            {winningsModal}
            {withdrawalHistoryModal}
            {featureModals}
            {playerChatModal}
            {playerGeneralChatModal}
            {agentModals}
            <ToastContainer toasts={toasts} />
        </>
    );
};

const root = ReactDOM.createRoot(document.getElementById('root')!);
root.render(<Game />);