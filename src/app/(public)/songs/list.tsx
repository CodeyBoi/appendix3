'use client';

import React, { Fragment, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import SongListEntry from './entry';
import { api } from 'trpc/react';
import { IconMusicPlus, IconPin, IconSearch } from '@tabler/icons-react';
import { useSearchParamsState } from 'hooks/use-search-params-state';
import TextInput from 'components/input/text-input';
import Tooltip from 'components/tooltip';
import ActionIcon from 'components/input/action-icon';
import { lang } from 'utils/language';

export interface Song {
  id: string;
  title: string;
  author: string;
  melody: string;
  views: number;
}

interface SongListProps {
  pinnedSongs: Song[];
}

export type MatchFlag = 'title' | 'author' | 'melody' | 'views';

const filterSongs = (songs: Song[], search: string) => {
  if (search === '')
    return songs.map((song) => ({ ...song, matches: ['title' as MatchFlag] }));
  const searchLower = search.toLowerCase();
  return songs.flatMap((song) => {
    const matches: MatchFlag[] = [];
    const title = song.title.toLowerCase();
    if (title.includes(searchLower)) matches.push('title');

    // Only search for author and melody if the search string is longer than 2 characters
    if (search.length > 2) {
      const author = song.author.toLowerCase();
      if (author.includes(searchLower)) matches.push('author');
      const melody = song.melody.toLowerCase();
      if (melody.includes(searchLower)) matches.push('melody');
      if (searchLower === 'views') matches.push('views');
    }

    if (matches.length === 0) {
      return [];
    }

    return [
      {
        ...song,
        matches,
      },
    ];
  });
};

const genSongList = (songs: ReturnType<typeof filterSongs>) => {
  let prevTitleLetter: string | undefined;
  return songs.map(({ matches, ...song }) => {
    const titleLetter = song.title[0]?.toUpperCase() ?? '';
    let shouldAddLetter = false;
    if (titleLetter !== prevTitleLetter) {
      prevTitleLetter = titleLetter;
      shouldAddLetter = true;
    }
    return (
      <Fragment key={song.id}>
        {shouldAddLetter && <h5 className='py-2 pl-3'>{titleLetter}</h5>}
        <SongListEntry song={song} matches={matches} />
      </Fragment>
    );
  });
};

const SongList = ({ pinnedSongs: pinnedSongsProp }: SongListProps) => {
  const router = useRouter();

  const searchParams = useSearchParams();
  const [search, setSearch] = useSearchParamsState(
    'search',
    searchParams?.get('search') ?? '',
    true,
  );

  const { data: pinnedSongs, refetch: refetchPinnedSongs } =
    api.song.getPinned.useQuery(undefined, { initialData: pinnedSongsProp });

  const { data: allSongs } = api.song.getAll.useQuery();

  useEffect(() => {
    for (const song of pinnedSongs) {
      router.prefetch(`/songs/${song.id}`);
    }
  }, [pinnedSongs.map((song) => song.id).join(':')]);

  useEffect(() => {
    const interval = setInterval(() => {
      void refetchPinnedSongs();
    }, 3000);
    return () => {
      clearInterval(interval);
    };
  }, []);

  return (
    <div className='flex flex-col divide-y divide-solid text-base dark:divide-neutral-700'>
      <div className='fixed left-0 top-0 mt-14 w-full max-w-lg px-6 py-2 lg:ml-72 lg:px-8'>
        <div className='flex items-center justify-between gap-4'>
          <div className='grow bg-white dark:bg-darkBg'>
            <TextInput
              label={lang('Sök...', 'Search...')}
              icon={<IconSearch />}
              value={search}
              onChange={setSearch}
            />
          </div>
          <Tooltip position='bottom' text={lang('Skapa sång', 'Create song')}>
            <ActionIcon href='/admin/songs/new' variant='subtle'>
              <IconMusicPlus />
            </ActionIcon>
          </Tooltip>
        </div>
      </div>
      {pinnedSongs.length > 0 && (
        <>
          <div className='py-2 pl-3'>
            <IconPin />
          </div>
          {pinnedSongs.map((song) => (
            <SongListEntry key={song.id} song={song} />
          ))}
        </>
      )}
      {allSongs &&
        allSongs.length > 0 &&
        genSongList(filterSongs(allSongs, search))}
    </div>
  );
};

export default SongList;
