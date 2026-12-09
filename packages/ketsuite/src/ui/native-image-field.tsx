import { Field, ImageDropZone } from 'faifo-design'

/** Native multipart image field: no nested form and no auto-submit; its host owns metadata and save. */
export const NativeImageField = (props: {
  id: string
  name: string
  label: string
  chooseLabel: string
  help: string
  multipleError: string
  required?: boolean
}) => (
  <div data-native-image-field>
    <Field
      id={props.id}
      name={props.name}
      label={props.label}
      labelHidden
      width="md"
      help={props.help}
      control={
        <ImageDropZone
          label={props.label}
          viewer={
            <>
              <img data-native-image-preview hidden alt={props.label} />
              <span data-native-image-empty>{props.label}</span>
            </>
          }
          picker={
            <label data-ui="image-drop-picker">
              <input
                id={props.id}
                type="file"
                name={props.name}
                accept="image/jpeg,image/png,image/webp"
                required={props.required}
                aria-label={props.chooseLabel}
                aria-describedby={`${props.id}-help`}
                data-file-count-message={props.multipleError}
                autocomplete="off"
              />
              <span>{props.chooseLabel}</span>
            </label>
          }
        />
      }
    />
  </div>
)
