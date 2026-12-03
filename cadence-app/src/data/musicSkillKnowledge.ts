// Auto-extracted knowledge & empirical datasets from oweovan-dev/music-skill (MIT)
// Sources: style-maps.json, tonal-references.json, drum-statistics.json, association-words.tsv, moods.md, character-words.md, surge-roles.json

export interface StyleCheckOverride {
  ask?: boolean;
  params?: Record<string, number | boolean>;
}

export interface StyleFamilyInfo {
  map: string;
  publishedSlope: number | null;
  publishedGenre: string | null;
  checks: Record<string, StyleCheckOverride>;
}

export interface StyleMapEntry {
  id: string;
  family: string;
  tempoRange: [number | null, number | null] | null;
  publishedSlope: number | null;
  checks: Record<string, StyleCheckOverride>;
}

export interface TonalReferenceProfile {
  id: string;
  piece: string;
  music: string;
  slope100to4k: number;
  lowEndVsLineDb: number;
  topEndVsLineDb: number;
  integratedLufs: number;
  truePeakDbTp: number;
  plrDb: number;
  sideMinusMid: Record<string, number>;
}

export interface DrumFeelProfile {
  id: string;
  grid: number;
  backbeatShare: number;
  kickDownbeatShare: number;
  onset: Partial<Record<'kick' | 'snare' | 'hat_closed' | 'hat_open' | 'ride' | 'rim', number[]>>;
  medianVel: Record<'kick' | 'snare' | 'hat_closed' | 'hat_open' | 'ride' | 'rim', number>;
}

export interface MoodCueEntry {
  id: string;
  label: string;
  mode: string;
  tempoHint: string;
  registerHint: string;
  dynamicsHint: string;
  articulationGate: string;
  timbreHint: string;
  notes: string;
}

export interface CharacterCueEntry {
  id: string;
  words: string[];
  dimension: string;
  guidance: string;
}

export const STYLE_FAMILIES: Record<string, StyleFamilyInfo> = {
  "orchestral": {
    "map": "style-map-orchestral.md",
    "publishedSlope": null,
    "publishedGenre": null,
    "checks": {
      "pushes": {
        "ask": false
      }
    }
  },
  "horror": {
    "map": "style-map-horror.md",
    "publishedSlope": null,
    "publishedGenre": null,
    "checks": {
      "vertical": {
        "ask": false
      },
      "outside_chord": {
        "ask": false
      },
      "low_intervals": {
        "ask": false
      },
      "pushes": {
        "ask": false
      }
    }
  },
  "electronic": {
    "map": "style-map-electronic.md",
    "publishedSlope": -0.746,
    "publishedGenre": "electronic",
    "checks": {
      "pushes": {
        "ask": false
      }
    }
  },
  "jpop": {
    "map": "style-map-jpop.md",
    "publishedSlope": -0.943,
    "publishedGenre": "pop",
    "checks": {}
  },
  "pop": {
    "map": "style-map-pop.md",
    "publishedSlope": -0.943,
    "publishedGenre": "pop",
    "checks": {}
  },
  "rock": {
    "map": "style-map-rock.md",
    "publishedSlope": -0.979,
    "publishedGenre": "rock",
    "checks": {
      "parallels": {
        "ask": false
      }
    }
  },
  "beats": {
    "map": "style-map-beats.md",
    "publishedSlope": -0.814,
    "publishedGenre": "hip-hop",
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      },
      "pushes": {
        "ask": false
      }
    }
  },
  "jazz": {
    "map": "style-map-jazz.md",
    "publishedSlope": -1.293,
    "publishedGenre": "jazz",
    "checks": {}
  },
  "latin": {
    "map": "style-map-latin.md",
    "publishedSlope": null,
    "publishedGenre": null,
    "checks": {}
  },
  "chinese": {
    "map": "style-map-chinese.md",
    "publishedSlope": null,
    "publishedGenre": null,
    "checks": {}
  },
  "folk": {
    "map": "style-map-folk.md",
    "publishedSlope": -1.182,
    "publishedGenre": "folk",
    "checks": {}
  },
  "game": {
    "map": "style-map-game.md",
    "publishedSlope": null,
    "publishedGenre": null,
    "checks": {}
  }
};

export const STYLE_MAP_ENTRIES: Record<string, StyleMapEntry> = {
  "orchestral/baroque": {
    "id": "orchestral/baroque",
    "family": "orchestral",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "orchestral/classical-era": {
    "id": "orchestral/classical-era",
    "family": "orchestral",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "orchestral/romantic": {
    "id": "orchestral/romantic",
    "family": "orchestral",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "orchestral/impressionist": {
    "id": "orchestral/impressionist",
    "family": "orchestral",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "parallels": {
        "ask": false
      }
    }
  },
  "orchestral/post-tonal": {
    "id": "orchestral/post-tonal",
    "family": "orchestral",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "parallels": {
        "ask": false
      },
      "restatement": {
        "ask": false
      }
    }
  },
  "orchestral/neoclassical": {
    "id": "orchestral/neoclassical",
    "family": "orchestral",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "orchestral/minimalist": {
    "id": "orchestral/minimalist",
    "family": "orchestral",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "ask": false
      },
      "sections_alike": {
        "ask": false
      }
    }
  },
  "orchestral/cinematic": {
    "id": "orchestral/cinematic",
    "family": "orchestral",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "horror/shrieking-strings": {
    "id": "horror/shrieking-strings",
    "family": "horror",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "horror/drone-dread": {
    "id": "horror/drone-dread",
    "family": "horror",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "ask": false
      }
    }
  },
  "horror/ostinato-pulse": {
    "id": "horror/ostinato-pulse",
    "family": "horror",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "ask": false
      },
      "stiffness": {
        "ask": false
      }
    }
  },
  "horror/corrupted-innocence": {
    "id": "horror/corrupted-innocence",
    "family": "horror",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "electronic/house": {
    "id": "electronic/house",
    "family": "electronic",
    "tempoRange": [
      115,
      130
    ],
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      }
    }
  },
  "electronic/techno": {
    "id": "electronic/techno",
    "family": "electronic",
    "tempoRange": [
      120,
      140
    ],
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      }
    }
  },
  "electronic/trance": {
    "id": "electronic/trance",
    "family": "electronic",
    "tempoRange": [
      120,
      150
    ],
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      }
    }
  },
  "electronic/festival-edm": {
    "id": "electronic/festival-edm",
    "family": "electronic",
    "tempoRange": [
      126,
      132
    ],
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      }
    }
  },
  "electronic/hard-dance": {
    "id": "electronic/hard-dance",
    "family": "electronic",
    "tempoRange": [
      140,
      null
    ],
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      }
    }
  },
  "electronic/drum-and-bass": {
    "id": "electronic/drum-and-bass",
    "family": "electronic",
    "tempoRange": [
      160,
      180
    ],
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      }
    }
  },
  "electronic/uk-garage": {
    "id": "electronic/uk-garage",
    "family": "electronic",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      },
      "pushes": {
        "ask": true
      }
    }
  },
  "electronic/dubstep": {
    "id": "electronic/dubstep",
    "family": "electronic",
    "tempoRange": [
      135,
      145
    ],
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      },
      "pushes": {
        "ask": true
      }
    }
  },
  "electronic/future-bass": {
    "id": "electronic/future-bass",
    "family": "electronic",
    "tempoRange": [
      130,
      175
    ],
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      }
    }
  },
  "electronic/edm-trap": {
    "id": "electronic/edm-trap",
    "family": "electronic",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      }
    }
  },
  "electronic/electro": {
    "id": "electronic/electro",
    "family": "electronic",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "params": {
          "processes_vary": true
        }
      }
    }
  },
  "electronic/eurobeat": {
    "id": "electronic/eurobeat",
    "family": "electronic",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "electronic/synthwave": {
    "id": "electronic/synthwave",
    "family": "electronic",
    "tempoRange": [
      80,
      140
    ],
    "publishedSlope": null,
    "checks": {}
  },
  "electronic/chiptune": {
    "id": "electronic/chiptune",
    "family": "electronic",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "electronic/ambient": {
    "id": "electronic/ambient",
    "family": "electronic",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "ask": false
      },
      "sections_alike": {
        "ask": false
      },
      "restatement": {
        "ask": false
      }
    }
  },
  "electronic/idm": {
    "id": "electronic/idm",
    "family": "electronic",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "jpop/anime-opening": {
    "id": "jpop/anime-opening",
    "family": "jpop",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "jpop/fast-electro": {
    "id": "jpop/fast-electro",
    "family": "jpop",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "jpop/idol-pop": {
    "id": "jpop/idol-pop",
    "family": "jpop",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "jpop/city-pop": {
    "id": "jpop/city-pop",
    "family": "jpop",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "jpop/enka": {
    "id": "jpop/enka",
    "family": "jpop",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "pop/uptempo": {
    "id": "pop/uptempo",
    "family": "pop",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "pop/ballad": {
    "id": "pop/ballad",
    "family": "pop",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "pop/disco": {
    "id": "pop/disco",
    "family": "pop",
    "tempoRange": null,
    "publishedSlope": -0.804,
    "checks": {}
  },
  "pop/synth-pop": {
    "id": "pop/synth-pop",
    "family": "pop",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "pop/hyperpop": {
    "id": "pop/hyperpop",
    "family": "pop",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/classic-hard": {
    "id": "rock/classic-hard",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/punk": {
    "id": "rock/punk",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/alternative": {
    "id": "rock/alternative",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/shoegaze": {
    "id": "rock/shoegaze",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/post-rock": {
    "id": "rock/post-rock",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      },
      "static_texture": {
        "ask": false
      }
    }
  },
  "rock/progressive": {
    "id": "rock/progressive",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/surf": {
    "id": "rock/surf",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/heavy-metal": {
    "id": "rock/heavy-metal",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/thrash": {
    "id": "rock/thrash",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/power-metal": {
    "id": "rock/power-metal",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/extreme-metal": {
    "id": "rock/extreme-metal",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/doom": {
    "id": "rock/doom",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      }
    }
  },
  "rock/metalcore": {
    "id": "rock/metalcore",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "rock/nu-metal": {
    "id": "rock/nu-metal",
    "family": "rock",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "beats/lo-fi": {
    "id": "beats/lo-fi",
    "family": "beats",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "widespread_lowpass": {
        "ask": false
      }
    }
  },
  "beats/boom-bap": {
    "id": "beats/boom-bap",
    "family": "beats",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "beats/trap": {
    "id": "beats/trap",
    "family": "beats",
    "tempoRange": [
      100,
      176
    ],
    "publishedSlope": null,
    "checks": {}
  },
  "beats/drill": {
    "id": "beats/drill",
    "family": "beats",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "beats/phonk": {
    "id": "beats/phonk",
    "family": "beats",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "beats/trip-hop": {
    "id": "beats/trip-hop",
    "family": "beats",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "beats/g-funk": {
    "id": "beats/g-funk",
    "family": "beats",
    "tempoRange": [
      90,
      100
    ],
    "publishedSlope": null,
    "checks": {}
  },
  "jazz/swing": {
    "id": "jazz/swing",
    "family": "jazz",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "jazz/modern-combo": {
    "id": "jazz/modern-combo",
    "family": "jazz",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "jazz/modal": {
    "id": "jazz/modal",
    "family": "jazz",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "jazz/fusion": {
    "id": "jazz/fusion",
    "family": "jazz",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "jazz/smooth": {
    "id": "jazz/smooth",
    "family": "jazz",
    "tempoRange": [
      90,
      105
    ],
    "publishedSlope": null,
    "checks": {}
  },
  "jazz/gypsy": {
    "id": "jazz/gypsy",
    "family": "jazz",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "jazz/blues": {
    "id": "jazz/blues",
    "family": "jazz",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "jazz/funk": {
    "id": "jazz/funk",
    "family": "jazz",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      }
    }
  },
  "jazz/soul": {
    "id": "jazz/soul",
    "family": "jazz",
    "tempoRange": null,
    "publishedSlope": -1.03,
    "checks": {}
  },
  "latin/bossa-nova": {
    "id": "latin/bossa-nova",
    "family": "latin",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "latin/samba": {
    "id": "latin/samba",
    "family": "latin",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "latin/salsa": {
    "id": "latin/salsa",
    "family": "latin",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "latin/reggae": {
    "id": "latin/reggae",
    "family": "latin",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "latin/reggaeton": {
    "id": "latin/reggaeton",
    "family": "latin",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "latin/tango": {
    "id": "latin/tango",
    "family": "latin",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "latin/cumbia": {
    "id": "latin/cumbia",
    "family": "latin",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "latin/flamenco": {
    "id": "latin/flamenco",
    "family": "latin",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "chinese/sizhu": {
    "id": "chinese/sizhu",
    "family": "chinese",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "chinese/gufeng": {
    "id": "chinese/gufeng",
    "family": "chinese",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "chinese/shidaiqu": {
    "id": "chinese/shidaiqu",
    "family": "chinese",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "folk/celtic": {
    "id": "folk/celtic",
    "family": "folk",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "folk/klezmer": {
    "id": "folk/klezmer",
    "family": "folk",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "folk/bluegrass": {
    "id": "folk/bluegrass",
    "family": "folk",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "folk/country": {
    "id": "folk/country",
    "family": "folk",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "latin/calypso-soca": {
    "id": "latin/calypso-soca",
    "family": "latin",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "game/town": {
    "id": "game/town",
    "family": "game",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "game/overworld": {
    "id": "game/overworld",
    "family": "game",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  },
  "game/dungeon": {
    "id": "game/dungeon",
    "family": "game",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {
      "repetition": {
        "ask": false
      }
    }
  },
  "game/battle": {
    "id": "game/battle",
    "family": "game",
    "tempoRange": null,
    "publishedSlope": null,
    "checks": {}
  }
};

export const TONAL_REFERENCES: Record<string, TonalReferenceProfile> = {
  "jazz": {
    "id": "jazz",
    "piece": "Late Set at the Corner",
    "music": "jazz blues for tenor saxophone and piano trio at 150 BPM",
    "slope100to4k": -2.83,
    "lowEndVsLineDb": -0.4,
    "topEndVsLineDb": -3.9,
    "integratedLufs": -15.03,
    "truePeakDbTp": -1.17,
    "plrDb": 13.9,
    "sideMinusMid": {
      "20-120": -15.5,
      "120-2000": -7.1,
      "2000-16000": -2.0
    }
  },
  "synthwave": {
    "id": "synthwave",
    "piece": "Midnight Coastline",
    "music": "synthwave: gated snare, octave bass, string-machine pads, square and supersaw leads",
    "slope100to4k": -3.37,
    "lowEndVsLineDb": 3.2,
    "topEndVsLineDb": -7.5,
    "integratedLufs": -10.51,
    "truePeakDbTp": -1.47,
    "plrDb": 9.0,
    "sideMinusMid": {
      "20-120": -57.1,
      "120-2000": -15.5,
      "2000-16000": -11.1
    }
  },
  "house": {
    "id": "house",
    "piece": "Signal Fire",
    "music": "festival house on the drum machine and synth engine, mastered loud",
    "slope100to4k": -4.11,
    "lowEndVsLineDb": -0.3,
    "topEndVsLineDb": -1.2,
    "integratedLufs": -9.07,
    "truePeakDbTp": -1.21,
    "plrDb": 7.9,
    "sideMinusMid": {
      "20-120": -39.5,
      "120-2000": -8.8,
      "2000-16000": -14.0
    }
  },
  "lofi": {
    "id": "lofi",
    "piece": "Rain on the Tram Line",
    "music": "lo-fi hip-hop: worn-tape piano, upright bass, bit-reduced kit, record noise",
    "slope100to4k": -4.79,
    "lowEndVsLineDb": -1.1,
    "topEndVsLineDb": -7.5,
    "integratedLufs": -14.05,
    "truePeakDbTp": -1.07,
    "plrDb": 13.0,
    "sideMinusMid": {
      "20-120": -36.8,
      "120-2000": -4.2,
      "2000-16000": -4.0
    }
  },
  "future_bass": {
    "id": "future_bass",
    "piece": "Paper Satellites",
    "music": "future bass: pumped supersaw chords, an 808, a half-time beat, a bell lead",
    "slope100to4k": -2.86,
    "lowEndVsLineDb": 6.2,
    "topEndVsLineDb": -2.3,
    "integratedLufs": -9.53,
    "truePeakDbTp": -1.19,
    "plrDb": 8.3,
    "sideMinusMid": {
      "20-120": -56.7,
      "120-2000": -11.3,
      "2000-16000": -15.3
    }
  },
  "chiptune": {
    "id": "chiptune",
    "piece": "Pixel Lantern",
    "music": "NES-style chiptune loop: two pulses, a triangle bass, noise drums",
    "slope100to4k": -3.97,
    "lowEndVsLineDb": -13.9,
    "topEndVsLineDb": -2.8,
    "integratedLufs": -13.99,
    "truePeakDbTp": -2.0,
    "plrDb": 12.0,
    "sideMinusMid": {
      "20-120": -60.0,
      "120-2000": -27.6,
      "2000-16000": -27.6
    }
  },
  "orchestral": {
    "id": "orchestral",
    "piece": "Above the Clouds",
    "music": "orchestral overture with wide dynamics, played in a hall",
    "slope100to4k": -2.86,
    "lowEndVsLineDb": -14.9,
    "topEndVsLineDb": -16.4,
    "integratedLufs": -17.0,
    "truePeakDbTp": -1.83,
    "plrDb": 15.2,
    "sideMinusMid": {
      "20-120": -6.9,
      "120-2000": -2.1,
      "2000-16000": -1.3
    }
  }
};

export const DRUM_FEEL_PROFILES: Record<string, DrumFeelProfile> = {
  "afrocuban": {
    "id": "afrocuban",
    "grid": 16,
    "backbeatShare": 0.076,
    "kickDownbeatShare": 0.639,
    "onset": {
      "kick": [
        0.639,
        0.132,
        0.026,
        0.379,
        0.519,
        0.132,
        0.255,
        0.0,
        0.521,
        0.098,
        0.02,
        0.333,
        0.545,
        0.084,
        0.2,
        0.004
      ],
      "snare": [
        0.072,
        0.383,
        0.166,
        0.481,
        0.086,
        0.244,
        0.339,
        0.299,
        0.114,
        0.475,
        0.224,
        0.365,
        0.116,
        0.166,
        0.335,
        0.202
      ],
      "hat_closed": [
        0.16,
        0.116,
        0.112,
        0.056,
        0.142,
        0.152,
        0.062,
        0.08,
        0.176,
        0.114,
        0.138,
        0.056,
        0.146,
        0.13,
        0.068,
        0.076
      ],
      "hat_open": [
        0.03,
        0.002,
        0.048,
        0.0,
        0.012,
        0.008,
        0.048,
        0.006,
        0.016,
        0.006,
        0.038,
        0.006,
        0.014,
        0.022,
        0.054,
        0.002
      ],
      "ride": [
        0.309,
        0.066,
        0.439,
        0.102,
        0.233,
        0.144,
        0.24,
        0.168,
        0.275,
        0.072,
        0.497,
        0.19,
        0.212,
        0.13,
        0.227,
        0.154
      ],
      "rim": [
        0.088,
        0.054,
        0.102,
        0.2,
        0.038,
        0.036,
        0.062,
        0.124,
        0.032,
        0.092,
        0.108,
        0.086,
        0.084,
        0.042,
        0.054,
        0.054
      ]
    },
    "medianVel": {
      "kick": 41,
      "snare": 56,
      "hat_closed": 49,
      "hat_open": 74,
      "ride": 51,
      "rim": 70
    }
  },
  "dance": {
    "id": "dance",
    "grid": 16,
    "backbeatShare": 0.77,
    "kickDownbeatShare": 0.906,
    "onset": {
      "kick": [
        0.906,
        0.008,
        0.069,
        0.334,
        0.436,
        0.029,
        0.096,
        0.075,
        0.866,
        0.044,
        0.069,
        0.344,
        0.445,
        0.301,
        0.09,
        0.069
      ],
      "snare": [
        0.027,
        0.163,
        0.081,
        0.04,
        0.854,
        0.134,
        0.054,
        0.263,
        0.102,
        0.213,
        0.194,
        0.067,
        0.779,
        0.173,
        0.184,
        0.276
      ],
      "hat_closed": [
        0.735,
        0.53,
        0.603,
        0.363,
        0.242,
        0.539,
        0.658,
        0.397,
        0.789,
        0.557,
        0.553,
        0.365,
        0.301,
        0.541,
        0.603,
        0.361
      ],
      "hat_open": [
        0.013,
        0.008,
        0.173,
        0.167,
        0.004,
        0.006,
        0.127,
        0.179,
        0.008,
        0.015,
        0.211,
        0.203,
        0.01,
        0.013,
        0.171,
        0.211
      ],
      "ride": [
        0.111,
        0.006,
        0.104,
        0.0,
        0.102,
        0.004,
        0.113,
        0.004,
        0.106,
        0.006,
        0.109,
        0.006,
        0.1,
        0.002,
        0.111,
        0.008
      ],
      "rim": [
        0.0,
        0.002,
        0.0,
        0.0,
        0.056,
        0.0,
        0.006,
        0.0,
        0.002,
        0.01,
        0.0,
        0.002,
        0.038,
        0.002,
        0.008,
        0.008
      ]
    },
    "medianVel": {
      "kick": 68,
      "snare": 67,
      "hat_closed": 65,
      "hat_open": 98,
      "ride": 81,
      "rim": 82
    }
  },
  "funk": {
    "id": "funk",
    "grid": 16,
    "backbeatShare": 0.607,
    "kickDownbeatShare": 0.871,
    "onset": {
      "kick": [
        0.871,
        0.033,
        0.285,
        0.442,
        0.087,
        0.228,
        0.09,
        0.343,
        0.328,
        0.152,
        0.507,
        0.25,
        0.066,
        0.165,
        0.083,
        0.104
      ],
      "snare": [
        0.193,
        0.347,
        0.14,
        0.05,
        0.749,
        0.319,
        0.204,
        0.527,
        0.161,
        0.471,
        0.154,
        0.186,
        0.673,
        0.286,
        0.328,
        0.506
      ],
      "hat_closed": [
        0.546,
        0.22,
        0.54,
        0.302,
        0.63,
        0.217,
        0.659,
        0.347,
        0.64,
        0.244,
        0.436,
        0.242,
        0.512,
        0.202,
        0.509,
        0.185
      ],
      "hat_open": [
        0.052,
        0.005,
        0.088,
        0.025,
        0.038,
        0.016,
        0.039,
        0.03,
        0.033,
        0.008,
        0.252,
        0.04,
        0.136,
        0.021,
        0.141,
        0.042
      ],
      "ride": [
        0.135,
        0.019,
        0.112,
        0.034,
        0.13,
        0.023,
        0.14,
        0.041,
        0.138,
        0.02,
        0.127,
        0.033,
        0.129,
        0.023,
        0.129,
        0.029
      ],
      "rim": [
        0.004,
        0.011,
        0.006,
        0.002,
        0.047,
        0.011,
        0.006,
        0.009,
        0.003,
        0.008,
        0.005,
        0.005,
        0.041,
        0.005,
        0.008,
        0.012
      ]
    },
    "medianVel": {
      "kick": 57,
      "snare": 46,
      "hat_closed": 55,
      "hat_open": 111,
      "ride": 69,
      "rim": 77
    }
  },
  "hiphop": {
    "id": "hiphop",
    "grid": 16,
    "backbeatShare": 0.635,
    "kickDownbeatShare": 0.872,
    "onset": {
      "kick": [
        0.872,
        0.036,
        0.43,
        0.373,
        0.105,
        0.179,
        0.411,
        0.331,
        0.401,
        0.243,
        0.399,
        0.085,
        0.084,
        0.212,
        0.215,
        0.339
      ],
      "snare": [
        0.121,
        0.197,
        0.089,
        0.123,
        0.733,
        0.154,
        0.166,
        0.145,
        0.103,
        0.158,
        0.094,
        0.113,
        0.835,
        0.168,
        0.162,
        0.263
      ],
      "hat_closed": [
        0.587,
        0.302,
        0.594,
        0.23,
        0.617,
        0.379,
        0.64,
        0.249,
        0.647,
        0.376,
        0.566,
        0.18,
        0.642,
        0.3,
        0.522,
        0.187
      ],
      "hat_open": [
        0.064,
        0.025,
        0.19,
        0.066,
        0.087,
        0.053,
        0.179,
        0.056,
        0.115,
        0.056,
        0.221,
        0.064,
        0.088,
        0.063,
        0.187,
        0.042
      ],
      "ride": [
        0.116,
        0.01,
        0.06,
        0.013,
        0.06,
        0.011,
        0.063,
        0.014,
        0.084,
        0.01,
        0.057,
        0.013,
        0.057,
        0.01,
        0.061,
        0.013
      ],
      "rim": [
        0.001,
        0.003,
        0.0,
        0.0,
        0.01,
        0.0,
        0.001,
        0.0,
        0.0,
        0.0,
        0.001,
        0.001,
        0.006,
        0.001,
        0.004,
        0.004
      ]
    },
    "medianVel": {
      "kick": 62,
      "snare": 102,
      "hat_closed": 68,
      "hat_open": 127,
      "ride": 98,
      "rim": 48
    }
  },
  "jazz_shuffle": {
    "id": "jazz_shuffle",
    "grid": 12,
    "backbeatShare": 0.094,
    "kickDownbeatShare": 0.328,
    "onset": {
      "kick": [
        0.328,
        0.021,
        0.109,
        0.162,
        0.019,
        0.194,
        0.188,
        0.017,
        0.181,
        0.217,
        0.026,
        0.232
      ],
      "snare": [
        0.083,
        0.121,
        0.269,
        0.196,
        0.126,
        0.198,
        0.075,
        0.215,
        0.262,
        0.234,
        0.107,
        0.224
      ],
      "hat_closed": [
        0.066,
        0.004,
        0.009,
        0.143,
        0.009,
        0.113,
        0.07,
        0.009,
        0.019,
        0.141,
        0.013,
        0.111
      ],
      "hat_open": [
        0.07,
        0.009,
        0.002,
        0.013,
        0.0,
        0.051,
        0.081,
        0.004,
        0.004,
        0.015,
        0.002,
        0.053
      ],
      "ride": [
        0.655,
        0.006,
        0.066,
        0.74,
        0.03,
        0.65,
        0.721,
        0.009,
        0.058,
        0.706,
        0.026,
        0.606
      ],
      "rim": [
        0.0,
        0.0,
        0.0,
        0.002,
        0.0,
        0.002,
        0.0,
        0.0,
        0.0,
        0.0,
        0.0,
        0.004
      ]
    },
    "medianVel": {
      "kick": 43,
      "snare": 34,
      "hat_closed": 55,
      "hat_open": 58,
      "ride": 77,
      "rim": 46
    }
  },
  "jazz": {
    "id": "jazz",
    "grid": 16,
    "backbeatShare": 0.339,
    "kickDownbeatShare": 0.535,
    "onset": {
      "kick": [
        0.535,
        0.029,
        0.118,
        0.126,
        0.186,
        0.042,
        0.129,
        0.115,
        0.367,
        0.051,
        0.183,
        0.128,
        0.186,
        0.042,
        0.081,
        0.118
      ],
      "snare": [
        0.277,
        0.234,
        0.274,
        0.229,
        0.451,
        0.236,
        0.287,
        0.277,
        0.292,
        0.273,
        0.299,
        0.177,
        0.452,
        0.218,
        0.293,
        0.284
      ],
      "hat_closed": [
        0.033,
        0.026,
        0.035,
        0.019,
        0.047,
        0.027,
        0.048,
        0.029,
        0.051,
        0.022,
        0.033,
        0.01,
        0.031,
        0.011,
        0.044,
        0.029
      ],
      "hat_open": [
        0.03,
        0.003,
        0.033,
        0.01,
        0.013,
        0.001,
        0.026,
        0.014,
        0.033,
        0.002,
        0.035,
        0.011,
        0.022,
        0.003,
        0.026,
        0.013
      ],
      "ride": [
        0.358,
        0.03,
        0.147,
        0.115,
        0.366,
        0.035,
        0.227,
        0.177,
        0.368,
        0.036,
        0.161,
        0.118,
        0.373,
        0.033,
        0.232,
        0.179
      ],
      "rim": [
        0.006,
        0.001,
        0.001,
        0.003,
        0.029,
        0.004,
        0.004,
        0.006,
        0.001,
        0.003,
        0.004,
        0.001,
        0.026,
        0.001,
        0.004,
        0.011
      ]
    },
    "medianVel": {
      "kick": 64,
      "snare": 48,
      "hat_closed": 67,
      "hat_open": 104,
      "ride": 62,
      "rim": 74
    }
  },
  "latin_shuffle": {
    "id": "latin_shuffle",
    "grid": 12,
    "backbeatShare": 0.306,
    "kickDownbeatShare": 0.609,
    "onset": {
      "kick": [
        0.609,
        0.26,
        0.004,
        0.166,
        0.025,
        0.136,
        0.102,
        0.336,
        0.0,
        0.149,
        0.111,
        0.128
      ],
      "snare": [
        0.06,
        0.115,
        0.043,
        0.187,
        0.004,
        0.009,
        0.089,
        0.021,
        0.14,
        0.021,
        0.017,
        0.03
      ],
      "hat_closed": [
        0.196,
        0.196,
        0.196,
        0.251,
        0.247,
        0.255,
        0.255,
        0.26,
        0.26,
        0.26,
        0.238,
        0.23
      ],
      "hat_open": [
        0.0,
        0.009,
        0.0,
        0.0,
        0.0,
        0.004,
        0.0,
        0.0,
        0.0,
        0.0,
        0.0,
        0.009
      ],
      "ride": [
        0.6,
        0.14,
        0.609,
        0.166,
        0.634,
        0.647,
        0.166,
        0.655,
        0.179,
        0.609,
        0.43,
        0.187
      ],
      "rim": [
        0.2,
        0.034,
        0.009,
        0.685,
        0.034,
        0.081,
        0.311,
        0.077,
        0.413,
        0.323,
        0.009,
        0.038
      ]
    },
    "medianVel": {
      "kick": 56,
      "snare": 73,
      "hat_closed": 44,
      "hat_open": 66,
      "ride": 67,
      "rim": 67
    }
  },
  "latin": {
    "id": "latin",
    "grid": 16,
    "backbeatShare": 0.23,
    "kickDownbeatShare": 0.818,
    "onset": {
      "kick": [
        0.818,
        0.127,
        0.04,
        0.453,
        0.48,
        0.044,
        0.431,
        0.163,
        0.665,
        0.209,
        0.05,
        0.398,
        0.479,
        0.074,
        0.394,
        0.19
      ],
      "snare": [
        0.324,
        0.409,
        0.429,
        0.527,
        0.308,
        0.461,
        0.394,
        0.504,
        0.308,
        0.46,
        0.421,
        0.481,
        0.269,
        0.426,
        0.38,
        0.425
      ],
      "hat_closed": [
        0.133,
        0.062,
        0.152,
        0.101,
        0.152,
        0.091,
        0.104,
        0.052,
        0.175,
        0.093,
        0.151,
        0.069,
        0.117,
        0.047,
        0.09,
        0.031
      ],
      "hat_open": [
        0.035,
        0.012,
        0.012,
        0.0,
        0.005,
        0.008,
        0.006,
        0.003,
        0.009,
        0.01,
        0.011,
        0.003,
        0.058,
        0.021,
        0.012,
        0.009
      ],
      "ride": [
        0.235,
        0.049,
        0.259,
        0.015,
        0.261,
        0.07,
        0.298,
        0.053,
        0.29,
        0.057,
        0.296,
        0.013,
        0.276,
        0.067,
        0.252,
        0.024
      ],
      "rim": [
        0.104,
        0.036,
        0.087,
        0.071,
        0.107,
        0.042,
        0.089,
        0.072,
        0.081,
        0.057,
        0.119,
        0.062,
        0.093,
        0.046,
        0.056,
        0.085
      ]
    },
    "medianVel": {
      "kick": 36,
      "snare": 45,
      "hat_closed": 56,
      "hat_open": 106,
      "ride": 60,
      "rim": 51
    }
  },
  "neworleans": {
    "id": "neworleans",
    "grid": 16,
    "backbeatShare": 0.624,
    "kickDownbeatShare": 0.881,
    "onset": {
      "kick": [
        0.881,
        0.07,
        0.032,
        0.554,
        0.301,
        0.163,
        0.318,
        0.329,
        0.653,
        0.123,
        0.269,
        0.489,
        0.391,
        0.09,
        0.352,
        0.207
      ],
      "snare": [
        0.676,
        0.603,
        0.612,
        0.7,
        0.664,
        0.583,
        0.732,
        0.651,
        0.566,
        0.74,
        0.621,
        0.502,
        0.717,
        0.597,
        0.563,
        0.654
      ],
      "hat_closed": [
        0.155,
        0.12,
        0.262,
        0.134,
        0.269,
        0.101,
        0.26,
        0.106,
        0.24,
        0.038,
        0.262,
        0.073,
        0.137,
        0.034,
        0.128,
        0.003
      ],
      "hat_open": [
        0.105,
        0.003,
        0.011,
        0.002,
        0.011,
        0.005,
        0.02,
        0.003,
        0.032,
        0.002,
        0.03,
        0.003,
        0.158,
        0.006,
        0.16,
        0.003
      ],
      "ride": [
        0.052,
        0.029,
        0.036,
        0.034,
        0.061,
        0.003,
        0.07,
        0.04,
        0.044,
        0.027,
        0.055,
        0.012,
        0.058,
        0.011,
        0.067,
        0.003
      ],
      "rim": [
        0.101,
        0.003,
        0.129,
        0.014,
        0.102,
        0.034,
        0.053,
        0.017,
        0.143,
        0.017,
        0.02,
        0.027,
        0.108,
        0.02,
        0.047,
        0.03
      ]
    },
    "medianVel": {
      "kick": 42,
      "snare": 50,
      "hat_closed": 66,
      "hat_open": 127,
      "ride": 75,
      "rim": 58
    }
  },
  "rock_shuffle": {
    "id": "rock_shuffle",
    "grid": 12,
    "backbeatShare": 0.63,
    "kickDownbeatShare": 0.865,
    "onset": {
      "kick": [
        0.865,
        0.032,
        0.236,
        0.397,
        0.025,
        0.233,
        0.708,
        0.068,
        0.311,
        0.445,
        0.035,
        0.195
      ],
      "snare": [
        0.109,
        0.082,
        0.159,
        0.707,
        0.101,
        0.155,
        0.148,
        0.188,
        0.329,
        0.66,
        0.118,
        0.287
      ],
      "hat_closed": [
        0.329,
        0.272,
        0.36,
        0.353,
        0.365,
        0.445,
        0.288,
        0.37,
        0.168,
        0.255,
        0.22,
        0.282
      ],
      "hat_open": [
        0.102,
        0.025,
        0.111,
        0.038,
        0.081,
        0.107,
        0.028,
        0.077,
        0.124,
        0.206,
        0.038,
        0.173
      ],
      "ride": [
        0.293,
        0.109,
        0.24,
        0.263,
        0.176,
        0.225,
        0.346,
        0.123,
        0.186,
        0.284,
        0.163,
        0.209
      ],
      "rim": [
        0.003,
        0.0,
        0.001,
        0.009,
        0.006,
        0.005,
        0.0,
        0.008,
        0.011,
        0.019,
        0.009,
        0.013
      ]
    },
    "medianVel": {
      "kick": 67,
      "snare": 98,
      "hat_closed": 71,
      "hat_open": 73,
      "ride": 74,
      "rim": 68
    }
  },
  "rock": {
    "id": "rock",
    "grid": 16,
    "backbeatShare": 0.62,
    "kickDownbeatShare": 0.655,
    "onset": {
      "kick": [
        0.655,
        0.036,
        0.227,
        0.178,
        0.327,
        0.042,
        0.245,
        0.187,
        0.382,
        0.054,
        0.4,
        0.13,
        0.236,
        0.06,
        0.242,
        0.172
      ],
      "snare": [
        0.133,
        0.15,
        0.146,
        0.086,
        0.688,
        0.099,
        0.145,
        0.212,
        0.189,
        0.209,
        0.241,
        0.104,
        0.673,
        0.137,
        0.172,
        0.203
      ],
      "hat_closed": [
        0.185,
        0.106,
        0.239,
        0.133,
        0.198,
        0.11,
        0.226,
        0.119,
        0.225,
        0.126,
        0.249,
        0.112,
        0.193,
        0.092,
        0.199,
        0.1
      ],
      "hat_open": [
        0.077,
        0.012,
        0.047,
        0.013,
        0.051,
        0.017,
        0.067,
        0.016,
        0.061,
        0.017,
        0.072,
        0.019,
        0.079,
        0.025,
        0.068,
        0.043
      ],
      "ride": [
        0.252,
        0.091,
        0.192,
        0.055,
        0.245,
        0.02,
        0.272,
        0.051,
        0.277,
        0.085,
        0.217,
        0.088,
        0.234,
        0.019,
        0.27,
        0.024
      ],
      "rim": [
        0.001,
        0.004,
        0.003,
        0.002,
        0.014,
        0.003,
        0.005,
        0.004,
        0.005,
        0.006,
        0.005,
        0.002,
        0.014,
        0.004,
        0.008,
        0.007
      ]
    },
    "medianVel": {
      "kick": 65,
      "snare": 71,
      "hat_closed": 70,
      "hat_open": 55,
      "ride": 70,
      "rim": 74
    }
  },
  "soul": {
    "id": "soul",
    "grid": 16,
    "backbeatShare": 0.827,
    "kickDownbeatShare": 0.916,
    "onset": {
      "kick": [
        0.916,
        0.073,
        0.062,
        0.12,
        0.206,
        0.022,
        0.153,
        0.051,
        0.412,
        0.161,
        0.558,
        0.024,
        0.193,
        0.142,
        0.19,
        0.297
      ],
      "snare": [
        0.162,
        0.215,
        0.122,
        0.025,
        0.909,
        0.084,
        0.157,
        0.239,
        0.168,
        0.339,
        0.089,
        0.055,
        0.81,
        0.13,
        0.146,
        0.164
      ],
      "hat_closed": [
        0.571,
        0.168,
        0.646,
        0.131,
        0.529,
        0.119,
        0.697,
        0.347,
        0.6,
        0.23,
        0.63,
        0.126,
        0.518,
        0.12,
        0.644,
        0.318
      ],
      "hat_open": [
        0.022,
        0.004,
        0.097,
        0.002,
        0.02,
        0.0,
        0.053,
        0.016,
        0.027,
        0.007,
        0.104,
        0.002,
        0.029,
        0.002,
        0.077,
        0.02
      ],
      "ride": [
        0.122,
        0.005,
        0.077,
        0.018,
        0.122,
        0.0,
        0.119,
        0.005,
        0.15,
        0.004,
        0.108,
        0.033,
        0.12,
        0.007,
        0.108,
        0.015
      ],
      "rim": [
        0.002,
        0.002,
        0.004,
        0.0,
        0.046,
        0.0,
        0.005,
        0.002,
        0.0,
        0.004,
        0.007,
        0.004,
        0.038,
        0.004,
        0.0,
        0.0
      ]
    },
    "medianVel": {
      "kick": 45,
      "snare": 81,
      "hat_closed": 65,
      "hat_open": 99,
      "ride": 45,
      "rim": 85
    }
  }
};

export const SURGE_CURATED_ROLES: Record<string, { use: string; patches: string[] }> = {
  "808": {
    "use": "an 808 bass: a long sine-based note whose pitch slides between overlapping notes",
    "patches": [
      "a_liv/basses/bonsai_808",
      "vospi/basses/808_builder_a"
    ]
  },
  "acid": {
    "use": "an acid line: velocity as the accent opening the filter, slides between overlapping notes",
    "patches": [
      "cybersoda/basses/acid_bassline_2",
      "factory/leads/squelch",
      "kinsey_dulcet/bass/acid_funk_bass",
      "kinsey_dulcet/basses/everybody_needs_a_303_really",
      "luna/basses/acid",
      "luna/basses/basic_acid",
      "luna/basses/sk_acid",
      "luna/plucks/acidic_feedback_plonk"
    ]
  },
  "ep_velocity": {
    "use": "how each electric piano changes with velocity, the patch as designed",
    "patches": [
      "bluelight/keys/treated_rhodes",
      "cybersoda/keys/vintage_ep",
      "cybersoda/keys/wurli",
      "emu/keys/light_ep",
      "emu/keys/trashion_ep",
      "factory/keys/dx_ep",
      "factory/keys/ep_1",
      "factory/keys/ep_2"
    ]
  },
  "swell": {
    "use": "a riser or a reverse cymbal that rises over its note and ends on the next beat: the peak within 0.1 s of the note end, a rise of 10 dB or more, and the centroid rising",
    "patches": [
      "nick_moritz/fx/sweep_noise_up_down",
      "damon_armani/drums/reverse_crash"
    ]
  }
};

export const MOOD_CUES: Record<string, MoodCueEntry> = {
  happy: {
    id: 'happy',
    label: 'Happy / Bright / Joyful',
    mode: 'Major (Ionian) — strongest cue',
    tempoHint: 'Fast (4.4–6 onsets/sec across voices)',
    registerHint: 'High (melody around F4–B5)',
    dynamicsHint: 'Moderate-to-bright',
    articulationGate: '0.25–0.55 (crisp staccato / detached)',
    timbreHint: 'Brighter upper partials, clean 5kHz+ air',
    notes: 'Eerola, Friberg & Bresin (2013): major mode + fast onset pace + short articulation.',
  },
  sad: {
    id: 'sad',
    label: 'Sad / Melancholy',
    mode: 'Natural Minor (Aeolian) — strongest cue',
    tempoHint: 'Slow (1.2–2 onsets/sec)',
    registerHint: 'Slightly low (F3–F4)',
    dynamicsHint: 'Softer (-5 to -10 dB / pp–mp)',
    articulationGate: '0.85–1.0 (legato connected)',
    timbreHint: 'Darker, softer high partials, gentle 500 Hz warmth',
    notes: 'Appoggiaturas and melodic sequences deepen emotional weight (Sloboda).',
  },
  peaceful: {
    id: 'peaceful',
    label: 'Peaceful / Calm / Tender',
    mode: 'Major / Lydian',
    tempoHint: 'Slow (1.2–2 onsets/sec)',
    registerHint: 'High & open',
    dynamicsHint: 'Soft (strong cue: pp–mp)',
    articulationGate: '0.85–1.0 (legato + sustain pedal)',
    timbreHint: 'Darker, warm & rounded (strong cue)',
    notes: 'Avoid abrupt transients; let releases and reverb space breathe.',
  },
  scary: {
    id: 'scary',
    label: 'Scary / Suspense / Uneasy',
    mode: 'Minor / Phrygian / Chromatic',
    tempoHint: 'Moderately fast bursts or unresolved dread drone',
    registerHint: 'Low register (strong cue: F3 & below)',
    dynamicsHint: 'Loud (ff) for alarm, or hushed pp drone for dread',
    articulationGate: 'Varied (held dread clusters + sharp stabs)',
    timbreHint: 'Brighter harsh partials / inharmonicity',
    notes: 'Horror relies on unresolved tension, drones, ostinato pulses, and minor 2nd/9th clusters.',
  },
  nostalgic: {
    id: 'nostalgic',
    label: 'Nostalgic / Retro / Lo-Fi',
    mode: 'Major7 / Minor9 / Dorian',
    tempoHint: 'Laid-back 72–96 BPM (or 80s 100–124 BPM)',
    registerHint: 'Warm mid-register (C3–C5)',
    dynamicsHint: 'Soft-to-medium, compressed tape feel',
    articulationGate: '0.75–0.95 with mild swing (1.2:1)',
    timbreHint: 'Lo-Fi tape wobble, rolled-off highs above 8–10 kHz, warm 500 Hz, or 80s gated snare + analog synth',
    notes: 'Winston & Saywood (2019); Merlini (2023): nostalgia comes from retro timbre & worn tape cues.',
  },
  energetic: {
    id: 'energetic',
    label: 'Energetic / Uplifting / Climax',
    mode: 'Major / Mixolydian / Driving Minor',
    tempoHint: 'High onset density & build risers into drop/chorus',
    registerHint: 'Lifted octave in Chorus/Drop vs Verse',
    dynamicsHint: 'Loudest and brightest section in the arrangement',
    articulationGate: '0.5–0.85 with push anticipations',
    timbreHint: 'Bright lead + percussion energy + sidechain pump',
    notes: 'Summach (2012); Solberg & Dibben (2019): chorus/drop must exceed verse in register, density, and brightness.',
  },
};

export const CHARACTER_WORD_CUES: CharacterCueEntry[] = [
  {
    id: 'bright_airy',
    words: ['bright', 'brilliant', 'airy', 'clean', 'crisp', 'clear', '明亮', '清澈', '通透'],
    dimension: 'Luminance',
    guidance: 'Boost upper-register voicing, pick brighter instrument/patch, preserve 5–16 kHz air, avoid unnecessary low-pass below 12 kHz (Senior 2012).',
  },
  {
    id: 'warm_thick',
    words: ['warm', 'thick', 'rich', 'deep', 'fat', 'soft', 'round', '温暖', '厚实', '柔和'],
    dimension: 'Mass & Texture',
    guidance: 'Add gentle 200–500 Hz warmth, roll off harsh 3–5 kHz partials, use wider downward voicing above Hoffmann low interval limits, softer velocity.',
  },
  {
    id: 'spacious',
    words: ['spacious', 'distant', 'church', 'hall', 'ambient', 'floating', '空灵', '宏大', '空间感'],
    dimension: 'Space',
    guidance: 'Route rhythm/pad tracks to Return A Reverb & Return B Tempo Delay; keep foreground lead drier and brighter than background layers (White 2009).',
  },
  {
    id: 'bouncy_driving',
    words: ['bouncy', 'driving', 'groovy', 'swinging', 'tight', '律动', '摇摆', '推进'],
    dimension: 'Motion',
    guidance: 'Use moderate syncopation (Witek et al. 2014), subtle 1.2:1 swing on sixteenths, anticipate chord changes by an eighth note, avoid stiff 100% block chords.',
  },
  {
    id: 'harsh_heavy',
    words: ['harsh', 'aggressive', 'intense', 'heavy', 'gritty', '炸裂', '凶猛', '失真'],
    dimension: 'Texture & Energy',
    guidance: 'Drive saturation/compression, emphasize 2–4 kHz presence, higher velocity (95–120), tight sidechain ducking between kick and bass.',
  },
];

export const ASSOCIATION_WORDS: string[] = ["ladle", "whisk", "colander", "spatula", "grater", "tongs", "kettle", "skillet", "saucer", "pestle", "peeler", "funnel", "toaster", "blender", "trivet", "wok", "pitcher", "saucepan", "skewer", "oven", "dumpling", "pretzel", "porridge", "waffle", "pancake", "noodle", "stew", "popcorn", "sushi", "taco", "bagel", "scone", "gravy", "risotto", "salad", "kebab", "pizza", "doughnut", "sandwich", "croissant", "curry", "custard", "toffee", "marmalade", "meringue", "sherbet", "fudge", "licorice", "lollipop", "sorbet", "nougat", "marshmallow", "sundae", "brownie", "cookie", "gingerbread", "truffle", "cobbler", "gumball", "chocolate", "lemon", "banana", "pineapple", "mango", "apricot", "plum", "grape", "fig", "olive", "pomegranate", "watermelon", "avocado", "rhubarb", "peach", "pear", "strawberry", "papaya", "turnip", "radish", "pumpkin", "cabbage", "artichoke", "carrot", "onion", "garlic", "celery", "cucumber", "potato", "tomato", "broccoli", "asparagus", "leek", "mustard", "vinegar", "pepper", "cinnamon", "nutmeg", "clove", "saffron", "salt", "sugar", "pickle", "chutney", "wasabi", "pesto", "honey", "butter", "cheese", "cider", "broth", "milk", "tea", "soda", "juice", "chisel", "wrench", "pliers", "trowel", "shovel", "rake", "sandpaper", "clamp", "screwdriver", "lathe", "ladder", "toolbox", "rasp", "solder", "shears", "wheelbarrow", "hinge", "latch", "pulley", "lever", "cog", "piston", "axle", "flywheel", "bearing", "nozzle", "spindle", "rivet", "gasket", "magnet", "switch", "chain", "socket", "propeller", "coil", "gauge", "lamp", "flashlight", "hairdryer", "fridge", "radiator", "intercom", "fan", "telephone", "projector", "camera", "typewriter", "antenna", "dishwasher", "stopwatch", "hourglass", "thermometer", "periscope", "binoculars", "sundial", "microscope", "telescope", "abacus", "sponge", "soap", "towel", "bathtub", "faucet", "drain", "plunger", "mop", "bucket", "broom", "bleach", "toothbrush", "comb", "dustpan", "loofah", "clothespin", "lint", "wardrobe", "cupboard", "drawer", "shelf", "hammock", "cradle", "bench", "footstool", "armchair", "sofa", "bookcase", "desk", "cot", "chest", "highchair", "cushion", "napkin", "rug", "mattress", "blanket", "quilt", "doormat", "coaster", "tablecloth", "doily", "curtain", "wallpaper", "jar", "vase", "basket", "barrel", "crate", "sack", "pouch", "trunk", "tin", "flask", "bottle", "tray", "bowl", "backpack", "lunchbox", "cage", "capsule", "suitcase", "tarpaulin", "burlap", "denim", "corduroy", "tweed", "linen", "wool", "felt", "lace", "gauze", "canvas", "fleece", "gingham", "tartan", "suede", "leather", "cotton", "yarn", "thread", "elastic", "button", "zipper", "buckle", "thimble", "spool", "stitch", "knot", "sequin", "hem", "pleat", "ruffle", "tassel", "fringe", "toggle", "collar", "sleeve", "pocket", "hood", "apron", "mitten", "scarf", "sock", "sandal", "slipper", "boot", "clog", "poncho", "cardigan", "hoodie", "overalls", "tuxedo", "beret", "bonnet", "helmet", "visor", "suspenders", "vest", "bathrobe", "parka", "wetsuit", "earmuffs", "sneaker", "jumpsuit", "gravel", "cement", "asphalt", "tar", "plaster", "plywood", "brick", "tile", "wire", "mesh", "putty", "grout", "clay", "cork", "wax", "foil", "cardboard", "parchment", "bamboo", "wicker", "straw", "porcelain", "terracotta", "glue", "marble", "granite", "slate", "sandstone", "flint", "pebble", "boulder", "chalk", "charcoal", "soot", "mud", "silt", "gutter", "chimney", "shingle", "attic", "cellar", "balcony", "porch", "patio", "doorstep", "windowsill", "shutter", "awning", "pantry", "doorknob", "floorboard", "alcove", "corridor", "lobby", "archway", "pillar", "dome", "banister", "scaffold", "escalator", "ramp", "weathervane", "tricycle", "unicycle", "scooter", "tractor", "bulldozer", "forklift", "tram", "rickshaw", "sled", "wagon", "caravan", "taxi", "monorail", "limousine", "steamroller", "locomotive", "gondola", "canoe", "raft", "barge", "ferry", "tugboat", "rowboat", "hovercraft", "blimp", "glider", "helicopter", "submarine", "parachute", "canyon", "cliff", "mesa", "ravine", "marsh", "paddock", "tundra", "peninsula", "iceberg", "crater", "plateau", "geyser", "knoll", "ridge", "quarry", "savanna", "inlet", "lagoon", "fjord", "reef", "cove", "slosh", "trickle", "gush", "drip", "ooze", "spill", "gurgle", "bubble", "swirl", "whirlpool", "squirt", "siphon", "soak", "pour", "melt", "dissolve", "steam", "fizz", "leak", "sizzle", "simmer", "roast", "bake", "fry", "knead", "stir", "chop", "mash", "marinate", "crumble", "glaze", "scramble", "ferment", "scorch", "char", "parch", "warp", "singe", "sputter", "flap", "waft", "billow", "flutter", "puff", "spray", "rustle", "hover", "plume", "draft", "vent", "inflate", "exhale", "teeter", "lurch", "waddle", "trudge", "stroll", "tiptoe", "prance", "crawl", "scurry", "slither", "pounce", "skip", "sprint", "wade", "climb", "paddle", "hike", "wobble", "tumble", "skid", "zigzag", "jostle", "twirl", "pivot", "rebound", "dangle", "sag", "sprawl", "wriggle", "fidget", "swoop", "bob", "sink", "unfurl", "seesaw", "sift", "nudge", "poke", "pinch", "squeeze", "twist", "crimp", "fold", "crumple", "fling", "juggle", "tug", "hoist", "scoop", "stack", "tickle", "grip", "tangle", "smear", "scrub", "wipe", "sprinkle", "shrug", "nod", "wink", "yawn", "stretch", "hiccup", "shiver", "grin", "frown", "squint", "sniff", "slouch", "crouch", "curtsy", "hug", "nibble", "sip", "giggle", "snore", "piggyback", "hexagon", "pyramid", "cube", "cone", "cylinder", "sphere", "oval", "diamond", "lattice", "mosaic", "stripe", "wedge", "notch", "dent", "crease", "herringbone", "paisley", "scallop", "gritty", "bumpy", "prickly", "sticky", "glossy", "matte", "gnarled", "brittle", "soggy", "crisp", "flaky", "slimy", "greasy", "jagged", "powdery", "frizzy", "fluffy", "squishy", "wrinkled", "tattered", "lukewarm", "rubbery", "clammy", "creak", "squeak", "clatter", "thud", "clank", "clink", "plop", "squelch", "ping", "squawk", "purr", "chirp", "cluck", "quack", "howl", "hoot", "croak", "screech", "whirr", "babble", "knock", "slam", "laundromat", "kiosk", "museum", "library", "warehouse", "factory", "diner", "supermarket", "sauna", "florist", "aquarium", "airport", "workshop", "treehouse", "igloo", "tent", "cabin", "shack", "bungalow", "motel", "boathouse", "apartment", "alley", "courtyard", "boardwalk", "playground", "campsite", "stadium", "junkyard", "shipyard", "orchard", "greenhouse", "zoo", "tunnel", "sewer", "canal", "aqueduct", "sidewalk", "lamppost", "culvert", "hydrant", "pylon", "mailbox", "pothole", "roundabout", "turnstile", "ditch", "dam", "haystack", "scarecrow", "trough", "furrow", "churn", "compost", "trellis", "hedge", "lawn", "birdbath", "beehive", "flowerpot", "silo", "watermill", "barn", "lichen", "moss", "fern", "ivy", "thistle", "nettle", "dandelion", "clover", "daisy", "tulip", "cactus", "bramble", "cedar", "oak", "birch", "maple", "palm", "mushroom", "kelp", "vine", "husk", "bark", "twig", "stump", "sapling", "bulb", "thorn", "pollen", "seed", "nectar", "pod", "sprout", "tendril", "leaf", "acorn", "pinecone", "wheat", "oat", "rice", "corn", "flax", "sesame", "mint", "basil", "parsley", "hamster", "hedgehog", "otter", "badger", "squirrel", "moose", "bison", "ferret", "armadillo", "kangaroo", "koala", "meerkat", "lemur", "giraffe", "zebra", "rhino", "hippo", "elephant", "camel", "walrus", "panda", "raccoon", "hare", "platypus", "heron", "crane", "pelican", "flamingo", "peacock", "parrot", "toucan", "ostrich", "penguin", "puffin", "magpie", "wren", "pigeon", "owl", "kingfisher", "gull", "rooster", "duck", "stork", "beetle", "moth", "snail", "caterpillar", "ladybug", "spider", "centipede", "ant", "bee", "cricket", "cicada", "mantis", "silkworm", "earwig", "jellyfish", "octopus", "squid", "whale", "dolphin", "eel", "trout", "minnow", "oyster", "mussel", "lobster", "barnacle", "urchin", "coral", "anemone", "stingray", "manatee", "pufferfish", "seal", "tadpole", "newt", "gecko", "chameleon", "tortoise", "crocodile", "kiln", "loom", "easel", "palette", "origami", "collage", "carpentry", "calligraphy", "bead", "whittle", "sculpt", "embroider", "knit", "weave", "braid", "stencil", "etch", "dye", "gild", "weld", "serve", "volley", "dunk", "slalom", "relay", "hurdle", "huddle", "touchdown", "goalpost", "somersault", "cartwheel", "handstand", "backflip", "lasso", "tightrope", "trapeze", "billiards", "croquet", "badminton", "hockey", "tennis", "golf", "snorkel", "hoop", "hopscotch", "leapfrog", "domino", "puzzle", "chess", "dice", "kite", "yoyo", "trampoline", "pinball", "bingo", "sandbox", "puppet", "pinwheel", "crossword", "beanbag", "teddy", "stapler", "paperclip", "eraser", "thumbtack", "pencil", "crayon", "envelope", "postcard", "stamp", "ink", "quill", "notebook", "clipboard", "calendar", "decal", "receipt", "ticket", "map", "blueprint", "paperweight", "bookmark", "ruler", "scissors", "sharpener", "globe", "confetti", "glitter", "tinsel", "balloon", "pinata", "garland", "picnic", "parade", "circus", "rodeo", "auction", "sleepover", "barbecue", "bazaar", "marathon", "birthday", "noon", "afternoon", "teatime", "bedtime", "weekend", "halftime", "recess", "harvest", "thaw", "siesta", "puddle", "sleet", "hail", "dew", "icicle", "slush", "overcast", "smog", "muggy", "whiteout", "chilly", "sweltering", "glint", "glare", "flicker", "reflector", "spotlight", "headlight", "strobe", "blur", "speckle", "blackout", "turquoise", "maroon", "beige", "magenta", "khaki", "scarlet", "periwinkle", "cream", "lilac", "antler", "hoof", "paw", "claw", "beak", "feather", "fin", "gill", "tusk", "tentacle", "mane", "tail", "snout", "pelt", "cobweb", "nest", "burrow", "footprint", "cocoon", "shell", "elbow", "knuckle", "ankle", "eyelash", "freckle", "earlobe", "thumb", "wrist", "heel", "chin", "knee", "shoulder", "navel", "tongue", "nostril", "cheek", "beard", "ponytail", "curl", "cowlick", "locket", "brooch", "bracelet", "necklace", "cufflink", "hairpin", "monocle", "sunglasses", "wristwatch", "badge", "medal", "parasol", "handkerchief", "wallet", "turbine", "conveyor", "generator", "boiler", "furnace", "girder", "radar", "printer", "treadmill", "jackhammer", "winch", "pump"];

export function drawInspirationWords(seedInput?: number, count = 12): { seed: number; words: string[] } {
  const seed = typeof seedInput === 'number' && Number.isFinite(seedInput)
    ? Math.abs(Math.floor(seedInput)) || 1
    : Math.floor(Math.random() * 0xffffffff);
  // Deterministic Mulberry32 shuffle-free partial Fisher-Yates
  let state = seed >>> 0;
  const rand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pool = [...ASSOCIATION_WORDS];
  const picked: string[] = [];
  const target = Math.min(count, pool.length);
  for (let i = 0; i < target; i += 1) {
    const idx = i + Math.floor(rand() * (pool.length - i));
    const tmp = pool[i];
    pool[i] = pool[idx];
    pool[idx] = tmp;
    picked.push(pool[i]);
  }
  return { seed, words: picked };
}

export function resolveStyleEntry(styleId?: string): {
  style: StyleMapEntry | null;
  family: StyleFamilyInfo | null;
  tonalRef: TonalReferenceProfile | null;
  recommendedFeel: string;
} {
  if (!styleId) {
    return { style: null, family: null, tonalRef: null, recommendedFeel: 'hiphop' };
  }
  const style = STYLE_MAP_ENTRIES[styleId] ?? null;
  const familyKey = style?.family ?? styleId.split('/')[0];
  const family = STYLE_FAMILIES[familyKey] ?? null;

  const refMap: Record<string, string> = {
    'electronic/synthwave': 'synthwave',
    'electronic/house': 'house',
    'electronic/future-bass': 'future_bass',
    'electronic/chiptune': 'chiptune',
    'beats/lo-fi': 'lofi',
    'jazz/swing': 'jazz',
    'jazz/modern-combo': 'jazz',
    'jazz/modal': 'jazz',
    'orchestral/cinematic': 'orchestral',
    'orchestral/romantic': 'orchestral',
  };
  const refId =
    refMap[styleId] ??
    (familyKey === 'jazz'
      ? 'jazz'
      : familyKey === 'orchestral'
        ? 'orchestral'
        : familyKey === 'beats'
          ? 'lofi'
          : familyKey === 'electronic'
            ? 'house'
            : '');
  const tonalRef = refId ? TONAL_REFERENCES[refId] ?? null : null;

  const feelMap: Record<string, string> = {
    'beats/lo-fi': 'hiphop',
    'beats/boom-bap': 'hiphop',
    'beats/trap': 'hiphop',
    'electronic/house': 'dance',
    'electronic/techno': 'dance',
    'electronic/trance': 'dance',
    'electronic/synthwave': 'dance',
    'jazz/swing': 'jazz',
    'jazz/funk': 'funk',
    'jazz/soul': 'soul',
    'latin/bossa-nova': 'latin',
    'latin/samba': 'afrocuban',
    'rock/classic-hard': 'rock',
    'rock/punk': 'rock',
  };
  const recommendedFeel =
    feelMap[styleId] ??
    (familyKey === 'jazz'
      ? 'jazz'
      : familyKey === 'electronic'
        ? 'dance'
        : familyKey === 'rock'
          ? 'rock'
          : familyKey === 'latin'
            ? 'latin'
            : 'hiphop');

  return { style, family, tonalRef, recommendedFeel };
}
