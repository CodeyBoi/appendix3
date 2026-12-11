import { CorpsFoodPrefs } from '@prisma/client';
import { z } from 'zod';
import { protectedProcedure, restrictedProcedure, router } from '../trpc';
import { corpsOrderByNumberDesc } from 'utils/corps';
import { intersection } from 'utils/array';
import { emptyToNull } from 'server/utils/transforms';
import { mailNewUser } from './mail';

export const corpsRouter = router({
  getSelf: protectedProcedure.query(async ({ ctx }) => {
    return ctx.prisma.corps.findUniqueOrThrow({
      include: {
        instruments: {
          include: {
            instrument: true,
          },
        },
        user: {
          select: {
            email: true,
          },
        },
        roles: {
          select: {
            name: true,
          },
        },
        foodPrefs: true,
      },
      where: {
        userId: ctx.session.user.id,
      },
    });
  }),

  getSelfId: protectedProcedure.query(({ ctx }) => {
    return ctx.session.user.corps.id;
  }),

  get: protectedProcedure
    .input(z.object({ id: z.string() }))
    .query(async ({ ctx, input }) => {
      const corpsQuery = ctx.prisma.corps.findUnique({
        include: {
          instruments: {
            select: {
              instrument: {
                select: {
                  name: true,
                },
              },
              isMainInstrument: true,
            },
          },
          user: {
            select: {
              email: true,
            },
          },
          roles: {
            select: {
              name: true,
            },
          },
          gigSignups: {
            select: {
              gig: {
                select: {
                  date: true,
                },
              },
            },
            where: {
              attended: true,
              gig: {
                date: {
                  gt: new Date('1970-01-02'),
                },
              },
            },
            orderBy: {
              gig: {
                date: 'asc',
              },
            },
            take: 1,
          },
          rehearsals: {
            select: {
              rehearsal: {
                select: {
                  date: true,
                },
              },
            },
            where: {
              rehearsal: {
                date: {
                  gt: new Date('1970-01-02'),
                },
              },
            },
            orderBy: {
              rehearsal: {
                date: 'asc',
              },
            },
            take: 1,
          },
          givenNicknames: {
            select: {
              createdBy: {
                select: {
                  number: true,
                  numberMarker: true,
                  bNumber: true,
                  firstName: true,
                  nickName: true,
                  lastName: true,
                  displayName: true,
                },
              },
              createdAt: true,
              nickname: true,
            },
            orderBy: {
              createdAt: 'desc',
            },
            distinct: ['nickname', 'createdById'],
          },
        },
        where: {
          id: input.id,
        },
      });

      const lastSeenAtQuery = ctx.prisma.corps.findUnique({
        where: {
          id: input.id,
        },
        select: {
          gigSignups: {
            select: {
              gig: {
                select: {
                  date: true,
                },
              },
            },
            where: {
              attended: true,
              gig: {
                date: {
                  gt: new Date('1970-01-02'),
                },
              },
            },
            orderBy: {
              gig: {
                date: 'desc',
              },
            },
            take: 1,
          },
          rehearsals: {
            select: {
              rehearsal: {
                select: {
                  date: true,
                },
              },
            },
            where: {
              rehearsal: {
                date: {
                  gt: new Date('1970-01-02'),
                },
              },
            },
            orderBy: {
              rehearsal: {
                date: 'desc',
              },
            },
            take: 1,
          },
        },
      });

      const pointsQuery = ctx.prisma.gig.aggregate({
        _sum: {
          points: true,
        },
        where: {
          signups: {
            some: {
              corpsId: input.id,
              attended: true,
            },
          },
        },
      });
      const [corps, points, lastSeenAtResult] = await Promise.all([
        corpsQuery,
        pointsQuery,
        lastSeenAtQuery,
      ]);
      if (!corps) {
        return null;
      }

      const getMaxDate = (date1?: Date, date2?: Date) => {
        if (!date1) {
          return date2 ?? null;
        } else if (!date2) {
          return date1;
        } else {
          return date1 > date2 ? date1 : date2;
        }
      };

      const lastSeenGig = lastSeenAtResult?.gigSignups[0]?.gig.date;
      const lastSeenRehearsal = lastSeenAtResult?.rehearsals[0]?.rehearsal.date;

      // Return min value of two nullable dates
      const getMinDate = (date1?: Date, date2?: Date) => {
        if (!date1) {
          return date2 ?? null;
        } else if (!date2) {
          return date1;
        } else {
          return date1 < date2 ? date1 : date2;
        }
      };

      // Calculate and update when corps joined if not already set
      const firstGigDate = corps.gigSignups[0]?.gig.date;
      const firstRehearsalDate = corps.rehearsals[0]?.rehearsal.date;
      const joinedAt = getMinDate(firstGigDate, firstRehearsalDate);
      if (!corps.joinedAt && joinedAt) {
        await ctx.prisma.corps.update({
          where: {
            id: corps.id,
          },
          data: {
            joinedAt,
          },
        });
      }

      return {
        ...corps,
        gigSignups: undefined,
        rehearsals: undefined,
        points: points._sum.points ?? 0,
        lastSeenAt: getMaxDate(lastSeenGig, lastSeenRehearsal),
        joinedAt,
      };
    }),

  updateSelf: protectedProcedure
    .input(
      z.object({
        nickName: z.string().transform(emptyToNull),
        pronouns: z.string().transform(emptyToNull),
        email: z.string(),
        contactURL: z.string(),
        vegetarian: z.boolean(),
        vegan: z.boolean(),
        glutenFree: z.boolean(),
        lactoseFree: z.boolean(),
        otherFoodPrefs: z.string().optional(),
        mainInstrument: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const {
        nickName,
        pronouns,
        email,
        contactURL,
        vegetarian,
        vegan,
        glutenFree,
        lactoseFree,
        otherFoodPrefs,
        mainInstrument,
      } = input;
      const corps = await ctx.prisma.corps.findUnique({
        where: {
          userId: ctx.session.user.id || '',
        },
      });

      if (!corps) {
        throw new Error('Not logged in');
      }

      const foodPrefs = {
        vegetarian,
        vegan,
        glutenFree,
        lactoseFree,
        other: otherFoodPrefs,
      };

      // Update main instrument (set all to false, then set main instrument to true)
      if (mainInstrument) {
        const instruments = await ctx.prisma.instrument.findMany({});
        const corpsMainInstrument = instruments.find(
          (instrument) => instrument.name === mainInstrument,
        );
        if (!corpsMainInstrument) {
          throw new Error('Invalid instrument');
        }
        const mainInstrumentId = corpsMainInstrument.id;
        await ctx.prisma.corpsInstrument.updateMany({
          where: {
            corpsId: corps.id,
          },
          data: {
            isMainInstrument: false,
          },
        });
        await ctx.prisma.corpsInstrument.update({
          where: {
            corpsId_instrumentId: {
              corpsId: corps.id,
              instrumentId: mainInstrumentId,
            },
          },
          data: {
            isMainInstrument: true,
          },
        });
      }

      if (nickName && nickName !== corps.nickName) {
        await ctx.prisma.nickname.create({
          data: {
            nickname: nickName,
            createdById: corps.id,
            forId: corps.id,
          },
        });
      }

      return ctx.prisma.corps.update({
        where: {
          id: corps.id,
        },
        data: {
          nickName,
          pronouns,
          contactURL,
          user: {
            update: {
              email: email.trim(),
            },
          },
          foodPrefs: {
            upsert: {
              create: foodPrefs,
              update: foodPrefs,
            },
          },
        },
      });
    }),

  upsert: restrictedProcedure('manageCorps')
    .input(
      z.object({
        id: z.string().optional(),
        firstName: z.string(),
        lastName: z.string(),
        nickName: z.string(),
        pronouns: z.string(),
        number: z.number().nullable(),
        numberMarker: z.string().nullable(),
        bNumber: z.number().nullable(),
        email: z.string(),
        contactURL: z.string(),
        mainInstrument: z.string(),
        otherInstruments: z.array(z.string()),
        roles: z.array(z.string()),
        language: z.enum(['sv', 'en']),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.otherInstruments.includes(input.mainInstrument)) {
        throw new Error('Main instrument cannot be in other instruments');
      }
      const instruments = await ctx.prisma.instrument.findMany({});
      const queryData = {
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        nickName:
          input.nickName.trim().length > 0 ? input.nickName.trim() : null,
        pronouns:
          input.pronouns.trim().length > 0 ? input.pronouns.trim() : null,
        contactURL:
          input.contactURL.trim().length > 0 ? input.contactURL.trim() : null,
        number: input.number,
        numberMarker: input.numberMarker,
        bNumber: input.bNumber,
        instruments: {
          createMany: {
            data: [
              {
                instrumentId:
                  instruments.find(
                    (instrument) => instrument.name === input.mainInstrument,
                  )?.id ?? 19,
                isMainInstrument: true,
              },
              ...input.otherInstruments.map((instrument) => ({
                instrumentId:
                  instruments.find((i) => i.name === instrument)?.id ?? 19,
                isMainInstrument: false,
              })),
            ],
          },
        },
        roles: {
          connect: input.roles.map((role) => ({
            name: role,
          })),
        },
        language: input.language,
      };

      if (input.id) {
        await ctx.prisma.corpsInstrument.deleteMany({
          where: {
            corpsId: input.id,
          },
        });
        const oldNickname = await ctx.prisma.corps.findUniqueOrThrow({
          where: {
            id: input.id,
          },
          select: {
            nickName: true,
          },
        });

        if (input.nickName !== oldNickname.nickName) {
          await ctx.prisma.nickname.create({
            data: {
              nickname: input.nickName,
              createdById: ctx.session.user.corps.id,
              forId: input.id,
            },
          });
        }
      }

      const res = await ctx.prisma.corps.upsert({
        where: {
          id: input.id ?? '',
        },
        update: {
          ...queryData,
          user: {
            update: {
              email: input.email,
            },
          },
        },
        create: {
          ...queryData,
          user: {
            connectOrCreate: {
              where: {
                email: input.email,
              },
              create: {
                email: input.email,
              },
            },
          },
        },
      });

      // Send mail to new user
      if (!input.id) {
        await mailNewUser(input.email, input.language);
      }

      return res;
    }),

  search: protectedProcedure
    .input(
      z.object({
        search: z.string().optional(),
        excludeSelf: z.boolean().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { search = '', excludeSelf = false } = input;
      const number = parseInt(search);
      const searchTerms = search.split(' ').filter((term) => !!term.trim());
      const matchingIds = await ctx.prisma.$transaction(
        searchTerms.map((s) =>
          ctx.prisma.corps.findMany({
            where: {
              userId: excludeSelf
                ? {
                    not: ctx.session.user.id || undefined,
                  }
                : undefined,
              OR: [
                {
                  firstName: {
                    contains: s,
                  },
                },
                {
                  lastName: {
                    contains: s,
                  },
                },
                {
                  nickName: {
                    contains: s,
                  },
                },
                {
                  number: isNaN(number) ? undefined : number,
                },
                {
                  bNumber: isNaN(number) ? undefined : number,
                },
                {
                  instruments: {
                    some: {
                      instrument: {
                        name: {
                          contains: s,
                        },
                      },
                    },
                  },
                },
              ],
            },
            select: {
              id: true,
            },
          }),
        ),
      );
      const intersectingIds = matchingIds.slice(1).reduce(
        (acc, ids) =>
          intersection(
            acc,
            ids.map((i) => i.id),
          ),
        matchingIds[0]?.map((i) => i.id) ?? [],
      );
      const corpsii = await ctx.prisma.corps.findMany({
        where: {
          userId: input.excludeSelf
            ? {
                not: ctx.session.user.id || undefined,
              }
            : undefined,
          id:
            searchTerms.length === 0
              ? undefined
              : {
                  in: intersectingIds,
                },
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          nickName: true,
          fullName: true,
          displayName: true,
          number: true,
          numberMarker: true,
          bNumber: true,
          instruments: {
            select: {
              isMainInstrument: true,
              instrument: {
                select: {
                  name: true,
                },
              },
            },
          },
        },
        orderBy: corpsOrderByNumberDesc,
      });
      return corpsii.map((corps) => ({
        id: corps.id,
        firstName: corps.firstName,
        lastName: corps.lastName,
        nickName: corps.nickName,
        fullName: corps.fullName,
        displayName: corps.displayName,
        number: corps.number,
        numberMarker: corps.numberMarker,
        bNumber: corps.bNumber,
        mainInstrument: corps.instruments.find((i) => i.isMainInstrument)
          ?.instrument.name,
        otherInstruments: corps.instruments
          .filter((i) => !i.isMainInstrument)
          .map((instrument) => instrument.instrument.name),
      }));
    }),

  getMainInstrument: protectedProcedure.query(async ({ ctx }) => {
    const corps = await ctx.prisma.corps.findUnique({
      include: {
        instruments: {
          include: {
            instrument: true,
          },
        },
      },
      where: {
        userId: ctx.session.user.id,
      },
    });
    if (!corps) {
      throw new Error('Calling user should always be defined');
    }
    const res = corps.instruments.find((i) => i.isMainInstrument)?.instrument;
    return res as { id: number; name: string; sectionId: number | null };
  }),

  getRoles: protectedProcedure.query(async ({ ctx }) => {
    const corps = await ctx.prisma.corps.findUnique({
      select: {
        roles: {
          select: {
            name: true,
          },
        },
      },
      where: {
        userId: ctx.session.user.id,
      },
    });
    if (!corps) {
      return null;
    }
    return corps.roles.map((role) => role.name);
  }),

  getPoints: protectedProcedure.query(async ({ ctx }) => {
    const corpsId = ctx.session.user.corps.id;
    const pointsQuery = await ctx.prisma.gig.aggregate({
      _sum: {
        points: true,
      },
      where: {
        signups: {
          some: {
            corpsId,
            attended: true,
          },
        },
      },
    });
    return pointsQuery._sum.points;
  }),

  setColorScheme: protectedProcedure
    .input(z.string())
    .mutation(async ({ ctx, input }) => {
      const corpsId = ctx.session.user.corps.id;
      await ctx.prisma.corps.update({
        where: {
          id: corpsId,
        },
        data: {
          colorScheme: input,
        },
      });
      return { success: true };
    }),

  getFoodPreferences: restrictedProcedure('viewFoodPrefs')
    .input(z.object({ corpsIds: z.string().or(z.array(z.string())) }))
    .query(async ({ ctx, input }) => {
      const corpsIds = Array.isArray(input.corpsIds)
        ? input.corpsIds
        : [input.corpsIds];
      const corps = await ctx.prisma.corps.findMany({
        where: {
          id: {
            in: corpsIds,
          },
        },
        include: {
          foodPrefs: true,
        },
      });
      return corps.reduce<Record<string, CorpsFoodPrefs>>((acc, corps) => {
        if (!corps.foodPrefs) {
          return acc;
        }
        acc[corps.id] = corps.foodPrefs;
        return acc;
      }, {});
    }),

  getLanguage: protectedProcedure.query(async ({ ctx }) => {
    const corpsId = ctx.session.user.corps.id;
    const corps = await ctx.prisma.corps.findUnique({
      where: {
        id: corpsId,
      },
      select: {
        language: true,
      },
    });
    return corps?.language ?? 'sv';
  }),

  setLanguage: protectedProcedure
    .input(z.enum(['sv', 'en']))
    .mutation(async ({ ctx, input }) => {
      const corpsId = ctx.session.user.corps.id;
      await ctx.prisma.corps.update({
        where: {
          id: corpsId,
        },
        data: {
          language: input,
        },
      });
      return { success: true };
    }),

  addRole: restrictedProcedure('managePermissions')
    .input(
      z.object({
        corpsId: z.string(),
        roleId: z.number(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.prisma.corps.update({
        where: {
          id: input.corpsId,
        },
        data: {
          roles: {
            connect: {
              id: input.roleId,
            },
          },
        },
      });
      return { success: true };
    }),

  removeRole: restrictedProcedure('managePermissions')
    .input(
      z.object({
        corpsId: z.string(),
        roleId: z.number(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.prisma.corps.update({
        where: {
          id: input.corpsId,
        },
        data: {
          roles: {
            disconnect: {
              id: input.roleId,
            },
          },
        },
      });
      return { success: true };
    }),

  changeNickname: protectedProcedure
    .input(
      z.object({
        corpsId: z.string().cuid(),
        nickname: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { corpsId, nickname } = input;
      const corps = await ctx.prisma.corps.findUnique({
        where: {
          id: corpsId,
        },
      });

      if (!corps) {
        throw new Error(`No corps with id '${corpsId}' found`);
      } else if (corps.number === null) {
        throw new Error('Cannot change nickname of corps without number');
      }

      await Promise.all([
        ctx.prisma.nickname.create({
          data: {
            nickname,
            createdById: ctx.session.user.corps.id,
            forId: corpsId,
          },
        }),
        ctx.prisma.corps.update({
          where: {
            id: corpsId,
          },
          data: {
            nickName: nickname,
          },
        }),
      ]);

      return {
        success: true,
      };
    }),
});
