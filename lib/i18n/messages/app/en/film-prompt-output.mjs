// Signed-in app copy (ADR-0107 phase B).
const messages = {
  "app.film.output.saveFailed": "The Studio draft could not be saved. Copy the prompt and paste it in Create.",
  "app.film.output.copied": "Prompt copied.",
  "app.film.output.copyHelp": "Copy the prompt from the text box.",
  "app.film.output.open": "Open in Studio",
  "app.film.output.limit": "This full prompt exceeds the model's {max}-character limit. Use an external workflow that accepts it; canonical descriptors stay complete.",
  "app.film.output.duration": "This model does not support the shot’s clip length. Choose a compatible workflow in setup.",
  "app.film.output.aspect": "This model does not support the shot’s frame format. Choose a compatible workflow in setup.",
  "app.film.output.canvasDuration": "This model does not create {seconds}-second clips. Type one of these in the Model field: {models}.",
  "app.film.output.canvasAspect": "This model does not support the {aspect} format. Type one of these in the Model field: {models}.",
  "app.film.output.catalog": "The live catalog must confirm this model before the prompt can open in Studio.",
  "app.film.output.price": "Choose required reference media in Create. The Studio shows the exact price before you press Generate."
};
export default messages;
