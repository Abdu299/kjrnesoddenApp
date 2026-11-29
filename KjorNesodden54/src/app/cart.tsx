import KeyboardScrollView from "../components/KeyboardScrollView";
import { useDeliveryEstimate } from "../hooks/use-delivery-estimate";
import { areaName } from "../services/deliveryPricing";
import { prepareCartDelivery, type CheckoutDeliveryQuote } from "../services/orderService";
import { useThemedStyles } from "../context/ThemeContext";
import type { AppThemeColors } from "../constants/app-theme";
import {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  Modal,
  SafeAreaView,
  TextInput,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import Ionicons from "@expo/vector-icons/Ionicons";

import {
  router,
} from "expo-router";

import {
  CartItem,
  useCart,
} from "../context/CartContext";

import {
  useAuth,
} from "../context/AuthContext";

import {
  ORDER_NOTE_LIMIT,
  submitCartOrder,
} from "../services/orderService";





// ==================================================
// GROUP TYPE
// ==================================================

type RestaurantCartGroup = {
  restaurantId:
    string;

  restaurantName:
    string;

  items:
    CartItem[];
};


// ==================================================
// CART
// ==================================================

export default function CartScreen() {
  const { styles, colors } = useThemedStyles(createStyles);

  const {
    user,
  } =
    useAuth();


  const {
    items,

    increaseQuantity,

    decreaseQuantity,

    removeItem,

    clearCart,

    totalItems,

    totalPrice,
  } =
    useCart();


  const [
    submittingOrder,
    setSubmittingOrder,
  ] =
    useState(
      false
    );

  const delivery = useDeliveryEstimate([...new Set(items.filter((item) => item.type !== "custom").map((item) => item.restaurantId))]);
  const deliveryFee = delivery.quote.fee;
  const [confirmedDeliveryQuote, setConfirmedDeliveryQuote] = useState<CheckoutDeliveryQuote | null>(null);
  const confirmationDeliveryFee = confirmedDeliveryQuote?.fee ?? null;
  const confirmationDeliveryZone = confirmedDeliveryQuote?.customerAreaId ? areaName(confirmedDeliveryQuote.customerAreaId) : "";
  const [checkingOrder, setCheckingOrder] = useState(false);
  const [showClearConfirmation, setShowClearConfirmation] = useState(false);
  const [showOrderConfirmation, setShowOrderConfirmation] = useState(false);
  const [showLoginConfirmation, setShowLoginConfirmation] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [customerNote, setCustomerNote] = useState("");
  useEffect(() => {
    if (items.length === 0) setCustomerNote("");
  }, [items.length]);

  // ==================================================
  // SPLIT CART
  // ==================================================

  const restaurantItems =
    items.filter(
      (
        item
      ) =>
        item.type !==
        "custom"
    );


  const customItems =
    items.filter(
      (
        item
      ) =>
        item.type ===
        "custom"
    );


  // ==================================================
  // GROUP BY RESTAURANT
  // ==================================================

  const restaurantGroups =
    restaurantItems.reduce<
      RestaurantCartGroup[]
    >(
      (
        groups,
        item
      ) => {
        const existingGroup =
          groups.find(
            (
              group
            ) =>
              group.restaurantId ===
              item.restaurantId
          );


        if (
          existingGroup
        ) {
          existingGroup
            .items
            .push(
              item
            );


          return groups;
        }


        groups.push({
          restaurantId:
            item.restaurantId,

          restaurantName:
            item.restaurantName,

          items:
            [
              item,
            ],
        });


        return groups;
      },

      []
    );


  // ==================================================
  // CLEAR
  // ==================================================

  const handleClearCart =
    () => {
      setShowClearConfirmation(true);
    };


  // ==================================================
  // SUBMIT ORDER
  // ==================================================

  const submittingOrderRef = useRef(false);

  const submitConfirmedOrder = async () => {
    if (submittingOrderRef.current) return;
    submittingOrderRef.current = true;
    setSubmittingOrder(true);

    try {
      const result = await submitCartOrder(
        items,
        totalPrice,
        confirmedDeliveryQuote ?? undefined,
        customerNote
      );

      clearCart();
      setCustomerNote("");

      if (result.telegramSent) {
        router.replace("/");
      } else {
        router.replace({
          pathname: "/customer-order/[id]",
          params: { id: result.orderGroupId, from: "checkout-notification-unconfirmed" },
        });
      }
    } catch (error) {
      console.log("Purchase error:", error);
      delivery.reloadEstimate();
      setOrderError(error instanceof Error ? error.message : "Noe gikk galt. Prøv igjen.");
    } finally {
      submittingOrderRef.current = false;
      setSubmittingOrder(false);
    }
  };


  // ==================================================
  // CONFIRM BEFORE BUY
  // ==================================================

  const handleBuy =
    async () => {
      if (
        submittingOrder
      ) {
        return;
      }


      if (!user) {
        setShowLoginConfirmation(true);

        return;
      }

      if (checkingOrder) return;
      setCheckingOrder(true);
      try {
        const currentQuote = await prepareCartDelivery(items);
        setConfirmedDeliveryQuote(currentQuote);
        setShowOrderConfirmation(true);
      } catch (error: any) {
        setOrderError(error.message || "Kunne ikke kontrollere leveringsprisen. Prøv igjen.");
      } finally { setCheckingOrder(false); }
    };


  // ==================================================
  // EMPTY
  // ==================================================

  if (
    items.length ===
    0
  ) {
    return (
      <SafeAreaView
        style={
          styles.container
        }
      >
        <View
          style={
            styles.header
          }
        >
          <TouchableOpacity
            style={
              styles.headerIconButton
            }
            onPress={() =>
              router.back()
            }
          >
            <Ionicons
              name="arrow-back"
              size={24}
              color={colors.text}
            />
          </TouchableOpacity>


          <Text
            style={
              styles.headerTitle
            }
          >
            Handlekurv
          </Text>


          <View
            style={
              styles.headerSpacer
            }
          />
        </View>


        <View
          style={
            styles.emptyContainer
          }
        >
          <View
            style={
              styles.emptyIcon
            }
          >
            <Ionicons
              name="cart-outline"
              size={42}
              color={colors.primary}
            />
          </View>


          <Text
            style={
              styles.emptyTitle
            }
          >
            Handlekurven er tom
          </Text>


          <Text
            style={
              styles.emptyDescription
            }
          >
            Legg til produkter fra restaurantene du ønsker.
          </Text>


          <TouchableOpacity
            style={
              styles.exploreButton
            }
            onPress={() =>
              router.replace(
                "/"
              )
            }
          >
            <Text
              style={
                styles.exploreButtonText
              }
            >
              Se restauranter
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }


  // ==================================================
  // CART UI
  // ==================================================

  return (
    <SafeAreaView
      style={
        styles.container
      }
    >
      {/* HEADER */}

      <View
        style={
          styles.header
        }
      >
        <TouchableOpacity
          style={
            styles.headerIconButton
          }
          onPress={() =>
            router.back()
          }
        >
          <Ionicons
            name="arrow-back"
            size={24}
            color={colors.text}
          />
        </TouchableOpacity>


        <View
          style={
            styles.headerCenter
          }
        >
          <Text
            style={
              styles.headerTitle
            }
          >
            Handlekurv
          </Text>


          <Text
            style={
              styles.headerSubtitle
            }
          >
            {totalItems}{" "}
            {totalItems ===
            1
              ? "produkt"
              : "produkter"}
          </Text>
        </View>


        <TouchableOpacity
          style={
            styles.headerIconButton
          }
          onPress={
            handleClearCart
          }
        >
          <Ionicons
            name="trash-outline"
            size={22}
            color={colors.danger}
          />
        </TouchableOpacity>
      </View>


      {/* CONTENT */}

      <KeyboardScrollView
        keyboardShouldPersistTaps="handled"
        style={
          styles.scroll
        }
        contentContainerStyle={
          styles.scrollContent
        }
      >
        {restaurantGroups.map(
          (
            group
          ) => {
            const restaurantTotal =
              group.items.reduce(
                (
                  total,
                  item
                ) =>
                  total +
                  item.price *
                    item.quantity,

                0
              );


            return (
              <View
                key={
                  group.restaurantId
                }
                style={
                  styles.restaurantCard
                }
              >
                {/* RESTAURANT HEADER */}

                <View
                  style={
                    styles.restaurantHeader
                  }
                >
                  <View
                    style={
                      styles.restaurantTitleContainer
                    }
                  >
                    <View
                      style={
                        styles.restaurantIcon
                      }
                    >
                      <Ionicons
                        name="restaurant-outline"
                        size={20}
                        color={colors.primary}
                      />
                    </View>


                    <Text
                      style={
                        styles.restaurantName
                      }
                    >
                      {group.restaurantName}
                    </Text>
                  </View>


                  <TouchableOpacity
                    onPress={() =>
                      router.push({
                        pathname:
                          "/restaurant/[id]",

                        params: {
                          id:
                            group.restaurantId,
                        },
                      })
                    }
                  >
                    <Text
                      style={
                        styles.addMoreText
                      }
                    >
                      Legg til mer
                    </Text>
                  </TouchableOpacity>
                </View>


                {/* PRODUCTS */}

                {group.items.map(
                  (
                    item,
                    index
                  ) => (
                    <View
                      key={
                        item.productId
                      }
                    >
                      {index >
                        0 && (
                        <View
                          style={
                            styles.divider
                          }
                        />
                      )}


                      <View
                        style={
                          styles.productRow
                        }
                      >
                        <View
                          style={
                            styles.productInfo
                          }
                        >
                          <Text
                            style={
                              styles.productName
                            }
                          >
                            {item.productName}
                          </Text>


                          <Text
                            style={
                              styles.productUnitPrice
                            }
                          >
                            {item.price.toLocaleString(
                              "nb-NO"
                            )}{" "}
                            kr per stk.
                          </Text>


                          <Text
                            style={
                              styles.productTotal
                            }
                          >
                            {(
                              item.price *
                              item.quantity
                            ).toLocaleString(
                              "nb-NO"
                            )}{" "}
                            kr
                          </Text>
                        </View>


                        <View
                          style={
                            styles.productActions
                          }
                        >
                          {/* QUANTITY */}

                          <View
                            style={
                              styles.quantityContainer
                            }
                          >
                            <TouchableOpacity
                              style={
                                styles.quantityButton
                              }
                              onPress={() =>
                                decreaseQuantity(
                                  item.productId
                                )
                              }
                            >
                              <Ionicons
                                name="remove"
                                size={18}
                                color={colors.primary}
                              />
                            </TouchableOpacity>


                            <Text
                              style={
                                styles.quantityText
                              }
                            >
                              {item.quantity}
                            </Text>


                            <TouchableOpacity
                              style={
                                styles.quantityButton
                              }
                              onPress={() =>
                                increaseQuantity(
                                  item.productId
                                )
                              }
                            >
                              <Ionicons
                                name="add"
                                size={18}
                                color={colors.primary}
                              />
                            </TouchableOpacity>
                          </View>


                          {/* REMOVE */}

                          <TouchableOpacity
                            style={
                              styles.removeButton
                            }
                            onPress={() =>
                              removeItem(
                                item.productId
                              )
                            }
                          >
                            <Ionicons
                              name="trash-outline"
                              size={18}
                              color={colors.danger}
                            />
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  )
                )}


                {/* RESTAURANT SUBTOTAL */}

                <View
                  style={
                    styles.restaurantTotalRow
                  }
                >
                  <Text
                    style={
                      styles.restaurantTotalLabel
                    }
                  >
                    Delsum
                  </Text>


                  <Text
                    style={
                      styles.restaurantTotalValue
                    }
                  >
                    {restaurantTotal.toLocaleString(
                      "nb-NO"
                    )}{" "}
                    kr
                  </Text>
                </View>
              </View>
            );
          }
        )}


        {/* ==================================================
            CUSTOM / FREE ORDERS
        ================================================== */}

        {customItems.map(
          (
            item
          ) => (
            <View
              key={
                item.productId
              }
              style={
                styles.customOrderCard
              }
            >
              <View
                style={
                  styles.customOrderHeader
                }
              >
                <View
                  style={
                    styles.customOrderTitleContainer
                  }
                >
                  <View
                    style={
                      styles.customOrderIcon
                    }
                  >
                    <Ionicons
                      name="bag-handle-outline"
                      size={21}
                      color={colors.primary}
                    />
                  </View>


                  <View
                    style={
                      styles.customOrderTitleTextContainer
                    }
                  >
                    <Text
                      style={
                        styles.customOrderLabel
                      }
                    >
                      Fri bestilling
                    </Text>


                    <Text
                      style={
                        styles.customOrderPlace
                      }
                    >
                      {item.customPlace ??
                        item.restaurantName}
                    </Text>
                  </View>
                </View>


                <TouchableOpacity
                  style={
                    styles.customOrderRemoveButton
                  }
                  onPress={() =>
                    removeItem(
                      item.productId
                    )
                  }
                >
                  <Ionicons
                    name="trash-outline"
                    size={19}
                    color={colors.danger}
                  />
                </TouchableOpacity>
              </View>


              <View
                style={
                  styles.customOrderRequestBox
                }
              >
                <Text
                  style={
                    styles.customOrderRequestLabel
                  }
                >
                  Hva skal hentes?
                </Text>


                <Text
                  style={
                    styles.customOrderRequest
                  }
                >
                  {item.customRequest ??
                    item.productName}
                </Text>
              </View>


              <View
                style={
                  styles.customOrderPriceRow
                }
              >
                <Ionicons
                  name="information-circle-outline"
                  size={18}
                  color={colors.textMuted}
                />

                <Text
                  style={
                    styles.customOrderPriceText
                  }
                >
                  Pris avtales separat og kommer i tillegg.
                </Text>
              </View>
            </View>
          )
        )}


        <View style={styles.noteSection}>
          <Text style={styles.noteLabel}>Beskjed til bestillingen (valgfritt)</Text>
          <TextInput
            accessibilityLabel="Beskjed til bestillingen"
            multiline
            editable={!submittingOrder}
            maxLength={ORDER_NOTE_LIMIT}
            value={customerNote}
            onChangeText={setCustomerNote}
            placeholder="F.eks. ring når du er fremme"
            placeholderTextColor={colors.textMuted}
            style={styles.noteInput}
          />
          <Text style={styles.noteHelper}>Beskjeden følger bestillingen til restaurantene og sjåføren.</Text>
        </View>

        {/* INFO */}

        <View
          style={
            styles.multiRestaurantInfo
          }
        >
          <Ionicons
            name="information-circle-outline"
            size={21}
            color={colors.textMuted}
          />

          <Text
            style={
              styles.multiRestaurantInfoText
            }
          >
            Du kan ha produkter fra flere restauranter og frie bestillinger i samme handlekurv.
          </Text>
        </View>
      </KeyboardScrollView>


      {/* ==================================================
          CHECKOUT
      ================================================== */}

      <View
        style={
          styles.checkoutContainer
        }
      >
        <View style={styles.totalRow}>
          <Text
            style={
              styles.totalLabel
            }
          >
            {customItems.length >
              0
              ? restaurantItems.length >
                0
                ? "Restaurantvarer"
                : "Pris"
              : "Varer"}
          </Text>


          <Text
            style={
              styles.totalValue
            }
          >
            {customItems.length >
              0 &&
            restaurantItems.length ===
              0
              ? "Avtales"
              : `${totalPrice.toLocaleString(
                  "nb-NO"
                )} kr`}
          </Text>
        </View>

        <View style={styles.deliveryRow}>
          <Text style={styles.deliveryLabel}>Levering</Text>
          <Text style={styles.deliveryValue}>
            {delivery.loading && restaurantItems.length > 0 ? "Henter…" : delivery.error && restaurantItems.length > 0 ? "Utilgjengelig" : deliveryFee !== null
              ? `${deliveryFee.toLocaleString("nb-NO")} kr`
              : "Avtales"}
          </Text>
        </View>

        {restaurantItems.length > 0 && (
          <Text style={styles.checkoutCustomNote}>
            {delivery.error || (delivery.loading ? "Henter leveringspris…" :
              delivery.quote.routes.map((route) => `${route.restaurantName}: ${areaName(route.restaurantAreaId)} → ${areaName(delivery.quote.customerAreaId)} · ${route.fee === null ? "avtales" : `${route.fee} kr`}`).join("\n"))}
            {delivery.quote.routes.length > 1 ? "\nDu betaler én leveringspris: den høyeste satsen." : ""}
          </Text>
        )}
        {!!delivery.error && restaurantItems.length > 0 && <TouchableOpacity onPress={delivery.reloadEstimate}>
          <Text style={styles.checkoutCustomNote}>Prøv å hente leveringsprisen igjen</Text>
        </TouchableOpacity>}

        {restaurantItems.length > 0 && deliveryFee !== null && !delivery.loading && !delivery.error && (
          <View style={styles.grandTotalRow}>
            <Text style={styles.grandTotalLabel}>Totalt</Text>
            <Text style={styles.grandTotalValue}>
              {(totalPrice + deliveryFee).toLocaleString("nb-NO")} kr
            </Text>
          </View>
        )}


        {customItems.length >
          0 &&
        restaurantItems.length >
          0 && (
          <Text
            style={
              styles.checkoutCustomNote
            }
          >
            Pris og eventuell ekstra levering for fri bestilling avtales separat.
          </Text>
        )}


        <TouchableOpacity
          style={[
            styles.buyButton,

            (submittingOrder || checkingOrder) &&
              styles.buyButtonDisabled,
          ]}
          onPress={
            handleBuy
          }
          disabled={submittingOrder || checkingOrder}
        >
          <Text
            style={
              styles.buyButtonText
            }
          >
            {submittingOrder
              ? "Sender bestilling..."
              : checkingOrder ? "Kontrollerer pris…" : "Kjøp"}
          </Text>
        </TouchableOpacity>
      </View>

      <Modal
        visible={showClearConfirmation}
        transparent
        animationType="fade"
        onRequestClose={() => setShowClearConfirmation(false)}
      >
        <View style={styles.confirmationBackdrop}>
          <View style={styles.confirmationCard}>
            <View style={styles.confirmationIcon}>
              <Ionicons
                name="trash-outline"
                size={28}
                color={colors.danger}
              />
            </View>

            <Text style={styles.confirmationTitle}>
              Tøm handlekurv?
            </Text>

            <Text style={styles.confirmationText}>
              Vil du fjerne alle produktene fra handlekurven?
            </Text>

            <View style={styles.confirmationActions}>
              <TouchableOpacity
                style={styles.confirmationCancelButton}
                onPress={() => setShowClearConfirmation(false)}
              >
                <Text style={styles.confirmationCancelText}>Avbryt</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.confirmationDeleteButton}
                onPress={() => {
                  setShowClearConfirmation(false);
                  clearCart();
                }}
              >
                <Text style={styles.confirmationDeleteText}>Tøm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showOrderConfirmation}
        transparent
        animationType="fade"
        onRequestClose={() => setShowOrderConfirmation(false)}
      >
        <View style={styles.confirmationBackdrop}>
          <View style={styles.confirmationCard}>
            <View style={styles.orderConfirmationIcon}>
              <Ionicons
                name="checkmark-circle-outline"
                size={31}
                color={colors.primary}
              />
            </View>

            <Text style={styles.confirmationTitle}>
              Bekreft bestilling
            </Text>

            <Text style={styles.confirmationText}>
              Du bestiller {totalItems} {totalItems === 1 ? "produkt" : "produkter"}.
            </Text>

            <View style={styles.orderSummaryBox}>
              <View style={styles.orderSummaryRow}>
                <Text style={styles.orderSummaryLabel}>Varer</Text>
                <Text style={styles.orderSummaryValue}>
                  {totalPrice.toLocaleString("nb-NO")} kr
                </Text>
              </View>

              <View style={styles.orderSummaryRow}>
                <Text style={styles.orderSummaryLabel}>Levering</Text>
                <Text style={styles.orderSummaryValue}>
                  {confirmationDeliveryFee !== null
                    ? `${confirmationDeliveryFee.toLocaleString("nb-NO")} kr${confirmationDeliveryZone ? ` (${confirmationDeliveryZone})` : ""}`
                    : "Avtales"}
                </Text>
              </View>

              {restaurantItems.length > 0 && confirmationDeliveryFee !== null && (
                <View style={[styles.orderSummaryRow, styles.orderSummaryTotal]}>
                  <Text style={styles.orderSummaryTotalText}>Totalt</Text>
                  <Text style={styles.orderSummaryTotalText}>
                    {(totalPrice + confirmationDeliveryFee).toLocaleString("nb-NO")} kr
                  </Text>
                </View>
              )}
            </View>

            <Text style={styles.confirmationText}>
              {confirmedDeliveryQuote?.routes.map((route) => `${route.restaurantName}: ${areaName(route.restaurantAreaId)} → ${areaName(confirmedDeliveryQuote.customerAreaId)} · ${route.fee === null ? "pris avtales" : `${route.fee} kr`}`).join("\n")}
              {confirmedDeliveryQuote && confirmedDeliveryQuote.routes.length > 1 ? "\nLevering belastes én gang med høyeste sats." : ""}
              {customItems.length > 0 ? "\nFri bestilling og eventuell ekstra levering avtales separat." : ""}
            </Text>

            <View style={styles.confirmationActions}>
              <TouchableOpacity
                style={styles.confirmationCancelButton}
                onPress={() => setShowOrderConfirmation(false)}
              >
                <Text style={styles.confirmationCancelText}>Avbryt</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.orderConfirmButton}
                onPress={() => {
                  setShowOrderConfirmation(false);
                  void submitConfirmedOrder();
                }}
              >
                <Text style={styles.confirmationDeleteText}>Ja, bestill</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showLoginConfirmation}
        transparent
        animationType="fade"
        onRequestClose={() => setShowLoginConfirmation(false)}
      >
        <View style={styles.confirmationBackdrop}>
          <View style={styles.confirmationCard}>
            <View style={styles.orderConfirmationIcon}>
              <Ionicons name="person-outline" size={28} color={colors.primary} />
            </View>

            <Text style={styles.confirmationTitle}>Logg inn for å bestille</Text>
            <Text style={styles.confirmationText}>
              Du kan se menyen uten konto, men må logge inn eller registrere deg for å sende bestillingen.
            </Text>

            <View style={styles.confirmationActions}>
              <TouchableOpacity
                style={styles.confirmationCancelButton}
                onPress={() => setShowLoginConfirmation(false)}
              >
                <Text style={styles.confirmationCancelText}>Avbryt</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.orderConfirmButton}
                onPress={() => {
                  setShowLoginConfirmation(false);
                  router.push("/login");
                }}
              >
                <Text style={styles.confirmationDeleteText}>Logg inn</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(orderError)}
        transparent
        animationType="fade"
        onRequestClose={() => setOrderError("")}
      >
        <View style={styles.confirmationBackdrop}>
          <View style={styles.confirmationCard}>
            <View style={styles.confirmationIcon}>
              <Ionicons name="time-outline" size={29} color={colors.danger} />
            </View>
            <Text style={styles.confirmationTitle}>Kan ikke bestille nå</Text>
            <Text style={styles.confirmationText}>{orderError}</Text>
            <TouchableOpacity
              style={[styles.orderConfirmButton, { width: "100%" }]}
              onPress={() => setOrderError("")}
            >
              <Text style={styles.confirmationDeleteText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}


// ==================================================
// STYLES
// ==================================================

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor:
        colors.background,
    },

    header: {
      minHeight: 70,
      paddingHorizontal: 18,
      flexDirection: "row",
      alignItems: "center",
      justifyContent:
        "space-between",
      backgroundColor:
        colors.surface,
      borderBottomWidth: 1,
      borderBottomColor:
        colors.border,
    },

    headerIconButton: {
      width: 44,
      height: 44,
      justifyContent:
        "center",
      alignItems:
        "center",
    },

    headerSpacer: {
      width: 44,
    },

    headerCenter: {
      alignItems:
        "center",
    },

    headerTitle: {
      fontSize: 20,
      fontWeight: "800",
      color: colors.text,
    },

    headerSubtitle: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
    },

    scroll: {
      flex: 1,
    },

    scrollContent: {
      padding: 18,
      paddingBottom: 30,
    },

    restaurantCard: {
      backgroundColor:
        colors.surface,
      borderRadius: 18,
      padding: 18,
      marginBottom: 18,
      borderWidth: 1,
      borderColor:
        colors.border,
    },

    restaurantHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent:
        "space-between",
      marginBottom: 18,
    },

    restaurantTitleContainer: {
      flexDirection: "row",
      alignItems: "center",
      flex: 1,
      paddingRight: 10,
    },

    restaurantIcon: {
      width: 38,
      height: 38,
      borderRadius: 12,
      justifyContent:
        "center",
      alignItems:
        "center",
      backgroundColor:
        colors.primarySoft,
      marginRight: 10,
    },

    restaurantName: {
      flex: 1,
      fontSize: 18,
      fontWeight: "800",
      color: colors.text,
    },

    addMoreText: {
      color: colors.primary,
      fontWeight: "700",
      fontSize: 13,
    },

    divider: {
      height: 1,
      backgroundColor:
        colors.divider,
      marginVertical: 16,
    },

    productRow: {
      flexDirection: "row",
      alignItems:
        "center",
    },

    productInfo: {
      flex: 1,
      paddingRight: 12,
    },

    productName: {
      fontSize: 16,
      fontWeight: "700",
      color: colors.text,
      marginBottom: 5,
    },

    productUnitPrice: {
      color: colors.textMuted,
      fontSize: 12,
      marginBottom: 6,
    },

    productTotal: {
      color: colors.text,
      fontSize: 15,
      fontWeight: "700",
    },

    productActions: {
      alignItems:
        "flex-end",
      gap: 10,
    },

    quantityContainer: {
      flexDirection: "row",
      alignItems: "center",
      borderWidth: 1,
      borderColor:
        colors.primaryBorder,
      borderRadius: 12,
      overflow: "hidden",
      backgroundColor:
        colors.primarySoft,
    },

    quantityButton: {
      width: 38,
      height: 38,
      justifyContent:
        "center",
      alignItems:
        "center",
    },

    quantityText: {
      minWidth: 28,
      textAlign: "center",
      fontSize: 15,
      fontWeight: "700",
      color: colors.text,
    },

    removeButton: {
      width: 38,
      height: 34,
      borderRadius: 9,
      borderWidth: 1,
      borderColor:
        colors.dangerBorder,
      justifyContent:
        "center",
      alignItems:
        "center",
    },

    restaurantTotalRow: {
      flexDirection: "row",
      justifyContent:
        "space-between",
      borderTopWidth: 1,
      borderTopColor:
        colors.border,
      paddingTop: 16,
      marginTop: 18,
    },

    restaurantTotalLabel: {
      fontSize: 14,
      color: colors.textMuted,
      fontWeight: "600",
    },

    restaurantTotalValue: {
      fontSize: 16,
      color: colors.text,
      fontWeight: "800",
    },

    customOrderCard: {
      backgroundColor:
        colors.surface,
      borderRadius: 18,
      padding: 18,
      marginBottom: 18,
      borderWidth: 1,
      borderColor:
        colors.primaryBorder,
    },

    customOrderHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent:
        "space-between",
      marginBottom: 16,
    },

    customOrderTitleContainer: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      paddingRight: 12,
    },

    customOrderIcon: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor:
        colors.primarySoft,
      justifyContent:
        "center",
      alignItems:
        "center",
      marginRight: 11,
    },

    customOrderTitleTextContainer: {
      flex: 1,
    },

    customOrderLabel: {
      fontSize: 12,
      color: colors.textMuted,
      fontWeight: "600",
      marginBottom: 2,
    },

    customOrderPlace: {
      fontSize: 18,
      color: colors.text,
      fontWeight: "800",
    },

    customOrderRemoveButton: {
      width: 38,
      height: 38,
      borderRadius: 10,
      borderWidth: 1,
      borderColor:
        colors.dangerBorder,
      justifyContent:
        "center",
      alignItems:
        "center",
    },

    customOrderRequestBox: {
      backgroundColor:
        colors.surfaceMuted,
      borderRadius: 12,
      padding: 14,
    },

    customOrderRequestLabel: {
      fontSize: 12,
      color: colors.textMuted,
      fontWeight: "700",
      marginBottom: 6,
    },

    customOrderRequest: {
      color: colors.text,
      fontSize: 15,
      lineHeight: 21,
    },

    customOrderPriceRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      marginTop: 14,
    },

    customOrderPriceText: {
      flex: 1,
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 18,
    },

    noteSection: { marginVertical: 14, gap: 8 },
    noteHelper: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
    noteLabel: { fontSize: 16, fontWeight: "700", color: colors.text },
    noteInput: {
      minHeight: 88, padding: 12, borderWidth: 1, borderColor: colors.border,
      borderRadius: 12, backgroundColor: colors.surface, color: colors.text, textAlignVertical: "top",
    },

    multiRestaurantInfo: {
      flexDirection: "row",
      alignItems:
        "flex-start",
      paddingHorizontal: 5,
      gap: 8,
    },

    multiRestaurantInfoText: {
      flex: 1,
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },

    checkoutContainer: {
      backgroundColor:
        colors.surface,
      paddingHorizontal: 20,
      paddingTop: 15,
      paddingBottom: 15,
      borderTopWidth: 1,
      borderTopColor:
        colors.border,
    },

    totalRow: {
      flexDirection: "row",
      justifyContent:
        "space-between",
      alignItems:
        "center",
      marginBottom: 13,
    },

    totalLabel: {
      fontSize: 16,
      color: colors.textSecondary,
      fontWeight: "600",
    },

    totalValue: {
      fontSize: 22,
      color: colors.text,
      fontWeight: "800",
    },

    deliveryRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 10,
    },

    deliveryLabel: {
      color: colors.textSecondary,
      fontSize: 14,
      fontWeight: "600",
    },

    deliveryValue: {
      color: colors.text,
      fontSize: 15,
      fontWeight: "700",
    },

    grandTotalRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingTop: 10,
      marginBottom: 13,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },

    grandTotalLabel: {
      color: colors.text,
      fontSize: 17,
      fontWeight: "800",
    },

    grandTotalValue: {
      color: colors.text,
      fontSize: 22,
      fontWeight: "800",
    },

    checkoutCustomNote: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 18,
      marginTop: -3,
      marginBottom: 12,
    },

    buyButton: {
      backgroundColor:
        colors.primaryFill,
      borderRadius: 13,
      paddingVertical: 16,
      alignItems:
        "center",
    },

    buyButtonDisabled: {
      opacity: 0.55,
    },

    buyButtonText: {
      color: colors.onPrimary,
      fontSize: 17,
      fontWeight: "800",
    },

    confirmationBackdrop: {
      flex: 1,
      backgroundColor: colors.backdrop,
      justifyContent: "center",
      alignItems: "center",
      padding: 24,
    },

    confirmationCard: {
      width: "100%",
      maxWidth: 380,
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 24,
      alignItems: "center",
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.2,
      shadowRadius: 20,
      elevation: 10,
    },

    confirmationIcon: {
      width: 58,
      height: 58,
      borderRadius: 29,
      backgroundColor: colors.dangerSoft,
      justifyContent: "center",
      alignItems: "center",
      marginBottom: 16,
    },

    orderConfirmationIcon: {
      width: 58,
      height: 58,
      borderRadius: 29,
      backgroundColor: colors.primarySoft,
      justifyContent: "center",
      alignItems: "center",
      marginBottom: 16,
    },

    confirmationTitle: {
      color: colors.text,
      fontSize: 21,
      fontWeight: "800",
      marginBottom: 8,
    },

    confirmationText: {
      color: colors.textSecondary,
      fontSize: 15,
      lineHeight: 22,
      textAlign: "center",
      marginBottom: 22,
    },

    confirmationActions: {
      width: "100%",
      flexDirection: "row",
      gap: 10,
    },

    confirmationCancelButton: {
      flex: 1,
      minHeight: 48,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },

    confirmationCancelText: {
      color: colors.textSecondary,
      fontSize: 15,
      fontWeight: "700",
    },

    confirmationDeleteButton: {
      flex: 1,
      minHeight: 48,
      borderRadius: 12,
      backgroundColor: colors.dangerFill,
      alignItems: "center",
      justifyContent: "center",
    },

    confirmationDeleteText: {
      color: colors.onPrimary,
      fontSize: 15,
      fontWeight: "800",
    },

    orderConfirmButton: {
      flex: 1,
      minHeight: 48,
      borderRadius: 12,
      backgroundColor: colors.primaryFill,
      alignItems: "center",
      justifyContent: "center",
    },

    orderSummaryBox: {
      width: "100%",
      backgroundColor: colors.surfaceMuted,
      borderRadius: 13,
      padding: 14,
      marginBottom: 20,
    },

    orderSummaryRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 5,
    },

    orderSummaryLabel: {
      color: colors.textSecondary,
      fontSize: 14,
      fontWeight: "600",
    },

    orderSummaryValue: {
      color: colors.text,
      fontSize: 15,
      fontWeight: "700",
    },

    orderSummaryTotal: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
      marginTop: 7,
      paddingTop: 12,
    },

    orderSummaryTotalText: {
      color: colors.text,
      fontSize: 16,
      fontWeight: "800",
    },

    emptyContainer: {
      flex: 1,
      justifyContent:
        "center",
      alignItems:
        "center",
      paddingHorizontal: 35,
    },

    emptyIcon: {
      width: 86,
      height: 86,
      borderRadius: 43,
      backgroundColor:
        colors.primarySoft,
      justifyContent:
        "center",
      alignItems:
        "center",
      marginBottom: 20,
    },

    emptyTitle: {
      fontSize: 23,
      fontWeight: "800",
      color: colors.text,
      marginBottom: 8,
    },

    emptyDescription: {
      fontSize: 15,
      lineHeight: 22,
      color: colors.textMuted,
      textAlign: "center",
      marginBottom: 25,
    },

    exploreButton: {
      backgroundColor:
        colors.primaryFill,
      borderRadius: 11,
      paddingHorizontal: 30,
      paddingVertical: 14,
    },

    exploreButtonText: {
      color: colors.onPrimary,
      fontWeight: "700",
      fontSize: 15,
    },
  });

